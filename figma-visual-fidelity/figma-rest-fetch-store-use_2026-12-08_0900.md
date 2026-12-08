# Figma REST data: fetching, storing and using sections, frames and nodes efficiently

**For:** a team that builds Angular UIs from one Figma file per project, reads Figma through the REST API with a personal access token (Enterprise plan, Full/Dev seat), and stores design data on disk so Claude Code reads small local files instead of calling Figma repeatedly.
**Companion to:** *Figma ↔ Angular visual fidelity* (revision 3.1), which contains `figma-pull.mjs`. This document researches how other tools, repos and MCP servers fetch and store Figma data, and lists concrete changes to the pull script.
**Researched:** December 2026. Limits and endpoints change; check the linked sources before relying on a number.

---

## TL;DR

1. **Fetch by node, never by file.** `GET /v1/files/:key/nodes?ids=…` with `depth` is the workhorse. `GET /v1/files/:key` without `depth` is the call that fails on large files with `400 Request too large`.
2. **Batch every request.** All node IDs from one file go in one `/nodes` call (split only when Figma says the response is too large); all renders from one file go in one `/images` call. Figma's rate-limit page recommends exactly this, and each call counts once against the limit, no matter how many IDs it carries.
3. **Check the version before fetching anything.** `/v1/files/:key/meta` is Tier 3 (150/min on Enterprise) while `/nodes` and `/images` are Tier 1 (20/min). One cheap version call per file per run is the right gate. The existing script already does this.
4. **Key the raw cache by `(fileKey, nodeId, version)`.** A node fetched at a given version never changes, so that cache entry never needs invalidating. Pin follow-up calls (`/images`) to the version the `/nodes` response returned, so data and picture come from the same snapshot.
5. **Store three layers per frame:** an outline (IDs, names, types, sizes: for navigation), a compact spec (values for agents and tests), and the raw JSON (local only, for re-deriving the spec). This is the same split the official Figma MCP server (`get_metadata` then `get_design_context`) and Framelink MCP (raw API → extractors → simplified output) use.
6. **Use Sections and "Ready for dev" to find what to pull.** `SECTION` and `FRAME` nodes carry `devStatus` (`READY_FOR_DEV` / `COMPLETED`). An outline call (file at `depth=2`, then `/nodes` on the sections at `depth=1` or `2`) finds a story's frames without pulling the file.
7. **Make the compact spec smaller, not the fetch.** The big win in agent tools comes from de-duplicating repeated styles into a lookup table and collapsing component instances, not from clever fetching.
8. **Webhooks aren't worth it for this setup.** They need a publicly reachable endpoint and "can edit" on the file, and `FILE_UPDATE` fires only after 30 minutes of inactivity. Polling `/meta` when work starts is cheaper and simpler.

---

## 1. How the data is shaped (and what's expensive)

```
File (key, version, lastModified)
└─ CANVAS (page)                       depth 1
   └─ SECTION / FRAME / COMPONENT ...  depth 2  ← top-level objects on the page
      └─ FRAME (screen)                depth 3  ← often what a story links to
         └─ layers ...                 depth 4+ ← where size explodes
```

- **Node IDs** look like `123:456`. URLs use `123-456`; the API uses `123:456`. Layers inside a component instance have compound IDs (`I123:456;789:12`) that point back into the main component.
- **Sections** are canvas containers that hold frames. They can carry a dev status and can be nested.
- **Most of a file's size is deep layers and vectors.** Text, icons and nested instances multiply the node count. Vector geometry (`geometry=paths`) is the largest single addition; leave it off unless you are exporting icons.
- **The whole file is the expensive unit.** Figma changed the error for oversized `GET file` requests to "Request too large" in December 2024 and tells callers to filter with `ids` and `depth`.
- **`GET /v1/files/:key?ids=…` is not the same as `/nodes`.** It returns the requested nodes plus the chain back to the root, and always returns every top-level canvas node "for historical reasons". Use `/nodes` when you know the IDs.

---

## 2. REST levers

### 2.1 Endpoints, tiers and Enterprise limits (Dev/Full seat, per minute)

| Endpoint | Use | Tier | Enterprise limit |
|---|---|---|---|
| `GET /v1/files/:key/meta` | File `version`, `lastModified`. The change gate. | 3 | 150/min |
| `GET /v1/files/:key?depth=2` | Pages + top-level objects (sections, frames). Outline seed. | 1 | 20/min |
| `GET /v1/files/:key/nodes?ids=a,b,c&depth=N` | Node JSON for many nodes in one call. | 1 | 20/min |
| `GET /v1/images/:key?ids=a,b,c&format=png&scale=2` | Renders, many nodes per call. | 1 | 20/min |
| `GET /v1/files/:key/images` | Image-fill URLs by `imageRef`. | 2 | 100/min |
| `GET /v1/files/:key/variables/local` | All variables used in the file, with collections and modes. | 2 | 100/min |
| `GET /v1/files/:key/versions` | Version history (needs `file_versions:read`). | 2 | 100/min |

- Limits are tracked per user who created the token, per plan, using a leaky bucket. A 429 carries `Retry-After` (seconds), `X-Figma-Plan-Tier`, `X-Figma-Rate-Limit-Type` (`high` for Full/Dev seats, `low` for View/Collab) and an upgrade link.
- **A View or Collab seat gets 20 Tier 1 calls per month**, not per minute. If a teammate runs the pull with a viewer-seat token it will stop almost at once. Log `X-Figma-Rate-Limit-Type` on 429 so this is obvious.
- Sources: https://developers.figma.com/docs/rest-api/rate-limits/ · https://developers.figma.com/docs/rest-api/file-endpoints

### 2.2 Parameters that cut size

| Parameter | Effect | Use it |
|---|---|---|
| `ids` (on `/nodes`) | Only these subtrees. | Always. Comma-separated, URL-encoded. |
| `depth` | `/nodes`: `depth=1` returns only direct children of each requested node. File: `depth=1` pages, `depth=2` top-level objects. | For outlines and section listing. Omit when you need a whole frame. |
| `geometry=paths` | Adds vector path data. | Only for icon export. |
| `plugin_data=shared` | Adds shared plugin data. | Only if a plugin (for example a token plugin) stores data you need. |
| `version` | Fetch a specific snapshot. | Pin `/images` (and re-fetches) to the version `/nodes` returned. |
| `branch_data=true` (file) | Returns branch metadata. | When a Jira link points at a branch. Branch keys work as file keys on every endpoint. |

### 2.3 Response-size failures and how to split

- `400 Request too large. If applicable, filter by query params.` is a catch-all. Figma staff confirmed in the forum that it isn't endpoint-specific; it has also been reported on `variables/local` for very large files.
- `/images` has its own version: `Render timeout, try requesting fewer or smaller images`.
- **Adaptive splitting** works for both: send all IDs; on that 400, split the list in half and retry each half; stop splitting at one ID and report that node. No documented maximum ID count exists; forum users report requests of 500 IDs working, so size, not count, is what fails.

### 2.4 Images

- One `/images` call per file with every changed frame's ID. Render URLs expire after 30 days, so download right away (the script does).
- Renders are capped at 32 megapixels (larger images are scaled down). A 1440×4000 frame at `scale=2` is 23 MP and fits; very tall pages at `scale=2` may not.
- `use_absolute_bounds=true` renders the node's full box instead of the cropped one. Use it for text layers and for any frame where the app comparison is sensitive to a few cropped pixels.
- **Image fills** (photos inside the design) are a separate call: `GET /v1/files/:key/images` maps each fill's `imageRef` to a URL that expires within 14 days. `imageRef` is stable for the same image, so store fills content-addressed (`images/<imageRef>.png`) and download each once across all frames.

---

## 3. Knowing when something changed

| Method | Cost | Granularity | Fits this setup? |
|---|---|---|---|
| **`/meta` version check** | 1 Tier 3 call per file | File | **Yes. Already used.** |
| **Frame hash** (hash the node JSON) | 1 `/nodes` call per file (batched) | Frame | **Yes. Already used.** |
| **Spec diff** (compare compact specs) | Free (local) | Property | **Yes. Already used.** |
| `/versions` | 1 Tier 2 call, `file_versions:read` scope | Named versions with label and description | Useful if designers name a "handoff" version per story: pull that exact version with `version=`. |
| Webhook `FILE_UPDATE` | Server | File, fires after 30 min of no edits | No: needs a public HTTPS endpoint. |
| Webhook `FILE_VERSION_UPDATE` | Server | Named version created | No (same reason); good later if a team service exists. |
| Webhook `DEV_MODE_STATUS_UPDATE` | Server | Node: status, change message, linked dev resources | No (same reason); the best trigger if a server ever exists. |

Webhook details: contexts are team, folder (`project` in the API) and file; anyone with "can edit" on a file or folder can create one; limits are 3 per file, 5 per folder, 20 per team, and 600 file webhooks per Enterprise plan; failed deliveries are retried after 5, 30 and 180 minutes. Sources: https://developers.figma.com/docs/rest-api/webhooks/ · https://developers.figma.com/docs/rest-api/webhooks-events/

**How others do it:** ExFig (an open-source design-to-code exporter) advertises the same ladder: version tracking to skip unchanged files, plus an experimental per-node cache. The pull script's version → hash → diff ladder is the established pattern; nothing better exists for a local, token-on-a-laptop setup.

---

## 4. Sections and "Ready for dev": finding what to pull

Jira links sometimes point at a file or a page, not a frame. Two REST facts make discovery cheap:

- `SECTION` nodes have `devStatus` (`Ready for dev` or `Completed`, otherwise `null`) and `children`. `FRAME`, `COMPONENT_SET` and `INSTANCE` have the same `devStatus`. (The Plugin API doesn't expose it on groups, so designers should mark sections or frames, not groups.)
- An outline costs at most two Tier 1 calls per file, however big the file is:

```js
// 1) pages + top-level objects (sections and frames) — no layer data
const top = await (await api(`/v1/files/${key}?depth=2`)).json();
const sections = top.document.children.flatMap(p => (p.children || []).filter(n => n.type === 'SECTION'));
// 2) what's inside the sections (depth=2 also covers one level of nested sections)
const inner = sections.length
  ? await (await api(`/v1/files/${key}/nodes?ids=${encodeURIComponent(sections.map(s => s.id).join(','))}&depth=2`)).json()
  : { nodes: {} };
// devStatus is on top-level frames and on section entries: inner.nodes[id].document.devStatus
```

Write the result to `design-specs/<fileKey>/outline.txt`, one line per node: type, name, size, ID, `devStatus`, link. That's the REST equivalent of the official MCP server's `get_metadata` (IDs, names, types, positions and sizes, no styles), which Figma recommends calling first on large designs, then fetching detail only for the sub-nodes you need.

A `--ready` filter on that outline ("frames and sections marked Ready for dev, changed since last pull") is the quickest way to answer "what should this story pull?"

**The current `--list` mode** calls `GET /v1/files/:key?depth=3` for the whole file. Depth 3 includes every child of every top-level frame on every page, which is exactly what grows into `Request too large` on a busy project file. Replace it with the two-step outline above.

---

## 5. How others store and slim Figma data

### 5.1 Framelink MCP (`figma-developer-mcp`, GLips/Figma-Context-MCP)

The most widely used community Figma MCP (about 16k GitHub stars, MIT). Relevant design choices:

- **Two tools:** `get_figma_data` (`fileKey`, optional `nodeId`, optional `depth`) and `download_figma_images`.
- **Single tree walk with pluggable extractors.** Layout, text, visuals and component extractors run in one pass. Presets such as `layoutAndText`, `contentOnly`, `visualsOnly` and `layoutOnly` let a caller fetch once and emit only what a task needs.
- **Style de-duplication into `globalVars`.** Each layout, text style, fill, stroke or effect is stored once in a table; nodes reference it by ID (or by the Figma style name when one exists). Repeated cards and list rows collapse to one style entry each.
- **Vectors collapsed.** `VECTOR` nodes become `IMAGE-SVG` placeholders instead of geometry.
- **Output formats:** `tree` (compact, default, for LLMs), `yaml`, or `json` (for scripts), via `--format`/`OUTPUT_FORMAT`.
- **No caching** is documented. Every call hits Figma.
- **Install (optional; uses a personal access token locally):**
  ```bash
  claude mcp add framelink -e FIGMA_API_KEY=figd_xxx -- npx -y figma-developer-mcp --stdio --no-telemetry
  ```
  Source: https://github.com/GLips/Figma-Context-MCP · docs: https://docs.framelink.ai/tools.md, https://docs.framelink.ai/configuration.md

**Take from it:** the extractor and `globalVars` ideas (section 6, items 5 and 6). **Don't adopt it as the store:** it has no cache or change detection, every answer enters Claude's context, and its output isn't shaped for the style test.

### 5.2 Official Figma MCP server

- `get_metadata`: sparse XML outline (IDs, names, types, positions, sizes) for very large selections.
- `get_design_context`: code and design context for one layer or selection; React + Tailwind by default.
- `get_screenshot`: one node, PNG; Figma notes it uses more tokens.
- `download_assets`: temporary URLs for up to 20 nodes per call; renders without export settings are capped near 4,096 px.
- Recommended flow for big selections: `get_metadata` first, then `get_design_context` on the sub-nodes you need.
- Source: https://developers.figma.com/docs/figma-mcp-server/tools-and-prompts

**Take from it:** outline first, detail on demand. **Keep using it for** `get_design_context` while writing a component; the REST store can't produce code hints.

### 5.3 Figma Console MCP (southleft/figma-console-mcp)

Reads through a Desktop Bridge plugin running inside Figma Desktop (Plugin API, not REST), with REST fallbacks for screenshots. It offers version diffs (`figma_diff_versions`, `figma_get_changes_since_version`), summaries by default with full JSON on request, and paging. It needs Figma Desktop running and a development plugin imported, so it doesn't fit an unattended pull. **Take from it:** summary-by-default, detail-on-request output. Source: https://github.com/southleft/figma-console-mcp

### 5.4 Token and asset exporters

| Tool | What it pulls | Pattern worth copying |
|---|---|---|
| `figma/variables-github-action-example` (official) | Variables ↔ token JSON in a GitHub Action | Variables are a per-file artifact pulled on a schedule, not per frame. |
| ExFig (DesignPipe/exfig) | Colors, icons, typography, variables → DTCG tokens and platform code | Version tracking + per-node cache; CI exit codes and JSON reports. |
| `@figma-export/cli` (marcomontalbano/figma-export) | Components as SVG, styles as Sass/CSS | Output plugins: one fetch, many output formats. |
| Figmagic (mikaelvesavuori/figmagic) | Tokens, graphics, React scaffolds | Writes a local copy of the Figma document and builds from it. |
| TokensBrücke (plugin + CLI) | Variables and styles → DTCG 2025.10 JSON | Standard token format if the token-name layer is ever built. |

These matter for the optional token-name layer (fidelity guide, section 8.3), not for frame specs.

### 5.5 What the patterns have in common

1. **Fetch the narrowest thing:** outline, then nodes by ID; whole files only at `depth` 1–2.
2. **Keep raw and compact separate.** Raw is for re-deriving; compact is for reading.
3. **De-duplicate styles** and reference them.
4. **Treat component instances as references** (component name + properties + overrides) instead of re-describing their internals.
5. **Cache by version; skip when the version didn't change.**
6. **Summary first, detail on request** when an agent reads the result.

---

## 6. Recommended changes to `figma-pull.mjs` (in priority order)

The current script already does the version gate, frame hash, spec diff, variable labelling, history and index. These changes cut calls and file sizes further.

| # | Change | Saves | Effort |
|---|---|---|---|
| 1 | **Batch `/nodes` per file.** Collect all screens' node IDs for a file into one call; adaptive split on `Request too large`. | N−1 Tier 1 calls per file when N screens changed | Small |
| 2 | **Batch `/images` per file** and pin it with `version=<nodes response version>`. | N−1 Tier 1 calls; no mismatch if the file changes mid-run | Small |
| 3 | **Outline + `--ready`** replacing `--list`'s `depth=3` whole-file call (section 4). | Avoids `Request too large`; cheaper discovery | Small |
| 4 | **Cache variables per file version** (`design-specs/<fileKey>/variables.json` + version). Skip `variables/local` when the version is unchanged. | Tier 2 call and a large response per run | Small |
| 5 | **Collapse instances** (`--collapse-instances`): for an `INSTANCE` whose component is already described, emit one line (component name, variant properties, overrides) and don't walk its children. Keep the full walk as the default until the style test is checked against collapsed specs. | Often most of the lines in list-heavy screens | Medium |
| 6 | **Style table in `spec.txt`**: put repeated value sets in a header (`S3 = bg #FFFFFF =color/surface · radius 8 · pad 12 16`) and reference `S3` on each line. Keep `spec.json` un-deduplicated for the test. | Large on repeated rows and cards | Medium |
| 7 | **Raw cache keyed by version**: `.figma-cache/<fileKey>/<version>/<nodeId>.json.gz` (gitignored) instead of `node.json` beside the spec. Re-deriving a spec after an extractor change then needs zero API calls. | API calls on re-derive; disk | Small |
| 8 | **Content-addressed image fills** by `imageRef` (only if frames contain photos you compare). | Repeat downloads | Small |
| 9 | **Rate-limit pacing and diagnostics:** space Tier 1 calls ≥3 s apart; on 429 log `X-Figma-Rate-Limit-Type` and `X-Figma-Plan-Tier`. | Fewer 429s; clear viewer-seat errors | Small |
| 10 | **`--check`** (already proposed in the guide, section 9.2): exit non-zero if any stored frame's version/hash moved; write nothing. | Pre-PR guard | Small |
| 11 | **Pull a named version** (`--version <id>` or the latest version whose label matches a story key, via `/versions`). Requires `file_versions:read`. | Stable target while design keeps moving | Small |

### 6.1 Sketch: batched, version-pinned fetch with adaptive split

```js
async function fetchNodes(key, ids, version) {
  const v = version ? `&version=${encodeURIComponent(version)}` : '';
  const res = await fetch(`${API}/v1/files/${key}/nodes?ids=${encodeURIComponent(ids.join(','))}${v}`,
    { headers: { 'X-Figma-Token': token } });
  if (res.status === 400 && ids.length > 1 && /too large|timeout/i.test(await res.clone().text())) {
    const mid = Math.ceil(ids.length / 2);
    const [a, b] = [await fetchNodes(key, ids.slice(0, mid), version), await fetchNodes(key, ids.slice(mid), version)];
    return { ...a, nodes: { ...a.nodes, ...b.nodes } };
  }
  if (!res.ok) throw new Error(`Figma ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();                       // nodes[id] may be null: node deleted or wrong ID
}

// per file: one nodes call for every screen whose file version changed, then one images call
const r = await fetchNodes(key, screensForFile.map(s => s.node));
const changed = screensForFile.filter(s => frameHash(r.nodes[s.node]?.document) !== cachedHash(s));
const imgs = changed.length
  ? await (await api(`/v1/images/${key}?ids=${encodeURIComponent(changed.map(s => s.node).join(','))}&format=png&scale=${scale}&version=${r.version}`)).json()
  : { images: {} };
```

Wire the existing `api()` retry (429 + `Retry-After`) into `fetchNodes` when adopting it; the sketch shows only the batching and splitting.

### 6.2 Store layout after the changes

```
design-specs/                         committed
  INDEX.md, index.json, CHANGES.md
  <fileKey>/
    outline.txt                       pages → sections → frames, devStatus, IDs, links
    variables.json                    + version it was read at
  <screen>/
    spec.txt  spec.json  meta.json  changes.txt  history/
.figma-cache/                         gitignored
  <fileKey>/<version>/<nodeId>.json.gz   raw node JSON, immutable
  renders/<fileKey>/<nodeId>@2x.png      (or keep frame@2x.png beside the spec, gitignored)
  fills/<imageRef>.png
```

---

## 7. Using the data with Claude (read order)

Cheapest first; stop as soon as the task is answerable.

1. `design-specs/INDEX.md`: which screens exist, story, last change.
2. `design-specs/<fileKey>/outline.txt`: find the frame or section for a story.
3. `design-specs/<screen>/changes.txt`: what moved since the last pull.
4. `design-specs/<screen>/spec.txt`: values and variable names.
5. The stored PNG, cropped to the region in question (the compare script already makes crops).
6. Figma MCP `get_design_context` on one sub-node: only while writing the component's code.
7. Figma MCP `get_screenshot`: only for a frame that isn't stored.

Put this order in the repo's `CLAUDE.md` (or the fidelity skill) so the agent doesn't reach for MCP first. The MCP server's limits (600 calls/day, 20/min on Enterprise Full/Dev seats) are rarely the problem; context size is.

---

## 8. Decisions summary

| Question | Answer |
|---|---|
| Whole file or nodes? | Nodes by ID. Whole file only at `depth` 1–2 for the outline. |
| One call per frame or batched? | Batched per file, split only on `Request too large`. |
| How to know something changed? | `/meta` version → frame hash → spec diff. Optionally pin to named versions. No webhooks. |
| How to find frames for a story? | Outline + `devStatus` (`--ready`), then the Jira link. |
| What to commit? | Outline, compact specs, variables, index, change log. Not raw JSON or PNGs. |
| How to keep agent reads small? | Style table, collapsed instances, outline-first read order. |
| Adopt Framelink MCP? | Optional for ad-hoc lookups; not as the store. |
| Adopt Figma Console MCP? | No (needs Figma Desktop + plugin running). |

---

## 9. Verify on the work machine before building

1. `curl -s -H "X-Figma-Token: $FIGMA_TOKEN" "https://api.figma.com/v1/files/<KEY>/meta"`: confirms the token and returns `version`.
2. `.../v1/files/<KEY>?depth=2`: check that sections appear and whether `devStatus` is set on the ones designers marked.
3. `.../v1/files/<KEY>/nodes?ids=<A>,<B>,<C>`: confirm a multi-ID call returns all three.
4. `.../v1/images/<KEY>?ids=<A>&format=png&scale=2&version=<version from step 3>`: confirm version pinning works on renders.
5. Optional: `.../v1/files/<KEY>/versions` (needs `file_versions:read`) to see whether designers name versions.
6. Grep one stored raw node JSON for `"annotations"` and `"measurements"`: Dev Mode annotations are documented in the Plugin API; whether the REST JSON for your nodes includes them should be checked before relying on them.

---

## Sources

- REST file endpoints (params, image limits, URL expiry): https://developers.figma.com/docs/rest-api/file-endpoints
- REST rate limits: https://developers.figma.com/docs/rest-api/rate-limits/
- REST changelog ("Request too large"): https://developers.figma.com/docs/rest-api/changelog
- REST node types (SECTION/FRAME `devStatus`, INSTANCE fields): https://developers.figma.com/docs/rest-api/file-node-types/
- Version history endpoint: https://developers.figma.com/docs/rest-api/version-history-endpoints/
- Webhooks and events: https://developers.figma.com/docs/rest-api/webhooks/ · https://developers.figma.com/docs/rest-api/webhooks-events/
- "Request too large" is a catch-all (Figma forum): https://forum.figma.com/report-a-problem-6/unable-to-export-local-variables-api-endpoint-returns-request-too-large-error-37437
- Large `/nodes` batches in practice (Figma forum): https://forum.figma.com/t/rest-api-rate-limit/11687/6
- Plugin API `DevStatus` and groups: https://developers.figma.com/docs/plugins/api/DevStatus · https://forum.figma.com/report-a-problem-6/group-nodes-do-not-expose-devstatus-in-the-plugin-api-47097
- Official Figma MCP tools: https://developers.figma.com/docs/figma-mcp-server/tools-and-prompts
- Framelink MCP: https://github.com/GLips/Figma-Context-MCP · https://docs.framelink.ai/tools.md · https://docs.framelink.ai/configuration.md
- Framelink extractor source (globalVars, single pass): https://glama.ai/mcp/servers/@GLips/Figma-Context-MCP/blob/c334c33a8b60c2a0dd85cecc102a0437aa8c9106/src/extractors/built-in.ts
- Figma Console MCP: https://github.com/southleft/figma-console-mcp
- Official variables sync example: https://github.com/figma/variables-github-action-example
- ExFig: https://github.com/DesignPipe/exfig
- figma-export: https://github.com/marcomontalbano/figma-export
- Figmagic: https://github.com/mikaelvesavuori/figmagic
- TokensBrücke: https://github.com/tokens-bruecke/figma-plugin
- Official REST OpenAPI spec and TypeScript types (`@figma/rest-api-spec`): https://github.com/figma/rest-api-spec
