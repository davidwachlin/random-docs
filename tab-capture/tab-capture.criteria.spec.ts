import { test, expect, type Page } from '@playwright/test';
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { captureTabStops, type TabReport, type TabCaptureOptions } from './tab-capture';

const B = (n: string, extra = '') => `<button ${extra}>${n}</button>`;
const names = (r: TabReport) => r.stops.map(s => /"(.*?)"/.exec(s.aria)?.[1] ?? s.aria);
const ind = (r: TabReport, name: string) => r.stops.find(s => s.aria.includes(`"${name}"`))!.focus;
type Case = [id: string, title: string, html: string, check: (r: TabReport, page: Page, dir: string) => unknown, opt?: { before?: (p: Page) => Promise<unknown>; options?: TabCaptureOptions; use?: object; csp?: string }];

const trap = (id: string, to: string) => `<script>document.getElementById('${id}').onkeydown=e=>{if(e.key==='Tab'){e.preventDefault();document.getElementById('${to}').focus()}}</script>`;
const cases: Case[] = [
  // Order
  ['A1', 'plain DOM order', B('a') + '<a href="#">b</a><input aria-label="c">', r => expect(names(r)).toEqual(['a', 'b', 'c'])],
  ['A1', 'nested, disabled and hidden items skipped', B('a') + B('x', 'disabled') + `<div hidden>${B('y')}</div><div inert>${B('z')}</div><details><summary>s</summary>${B('in')}</details>` + B('b'), r => expect(names(r).length).toBe(3)],
  ['A2', 'positive tabindex comes first', B('a') + B('late', 'tabindex=5') + B('early', 'tabindex=1'), r => expect(names(r)).toEqual(['early', 'late', 'a'])],
  ['A2', 'positive tabindex equal values', B('one', 'tabindex=2') + B('zero') + B('two', 'tabindex=2'), r => expect(names(r)).toEqual(['one', 'two', 'zero'])],
  ['A3', 'starts at the top after the user focused something', B('a') + B('b') + B('c'), r => expect(names(r)).toEqual(['a', 'b', 'c']), { before: p => p.getByText('b').focus() }],
  ['A3', 'starts at the top after scrolling and clicking', B('a') + '<div style="height:2000px"></div>' + B('b'), r => expect(names(r)).toEqual(['a', 'b']), { before: p => p.getByText('b').click() }],
  // End of walk
  ['A4', 'leaves the page normally', B('a') + B('b'), r => expect(r.end.reason).toBe('left page')],
  ['A4', 'single control', B('a'), r => { expect(r.end.reason).toBe('left page'); expect(r.stops.length).toBe(1); }],
  ['A4', 'nothing focusable', '<p>text</p>', r => { expect(r.stops.length).toBe(0); expect(r.end.reason).toBe('left page'); }],
  ['A5', 'trap in the middle', B('a') + B('b', 'id=b') + B('c', 'id=c') + B('d') + trap('c', 'b'), r => expect(r.end.reason).toBe('possible trap')],
  ['A5', 'trap back to the first control', B('a', 'id=a') + B('b', 'id=b') + B('c') + trap('b', 'a'), r => expect(r.end.reason).toBe('possible trap')],
  ['A5', 'control that swallows Tab', B('a') + '<textarea id=t aria-label=t></textarea>' + B('c') + trap('t', 't'), r => expect(r.end.reason).toBe('possible trap')],
  ['A5', 'first control swallows Tab', '<textarea id=t aria-label=t></textarea>' + B('c') + trap('t', 't'), r => expect(r.end.reason).toBe('possible trap')],
  ['A6', 'stop limit is reported', Array.from({ length: 8 }, (_, i) => B('b' + i)).join(''), r => { expect(r.end.reason).toBe('max stops'); expect(r.stops.length).toBe(5); }, { options: { maxStops: 5 } }],
  ['A6', 'long page of 120 controls', Array.from({ length: 120 }, (_, i) => B('b' + i)).join(' '), r => { expect(r.end.reason).toBe('left page'); expect(r.stops.length).toBe(120); }, { options: { maxStops: 200, settleMs: 20 } }],
  // Dialogs
  ['A7', 'native modal dialog', B('open', 'onclick="d.showModal()"') + `<dialog id=d>${B('yes')}${B('no')}</dialog>`, r => { expect(names(r)).toEqual(['yes', 'no']); expect(r.startedInDialog).toBe(true); expect(r.end.reason).not.toBe('possible trap'); }, { before: async p => { await p.keyboard.press('Tab'); await p.keyboard.press('Enter'); } }],
  ['A7', 'ARIA modal with its own focus loop', B('bg') + `<div role=dialog aria-modal=true aria-label=d>${B('one', 'id=o')}${B('two', 'id=t')}</div>` + trap('t', 'o'), r => { expect(names(r)).toEqual(['one', 'two']); expect(r.end.reason).toBe('returned to start'); }, { before: p => p.locator('#o').focus() }],
  ['A8', 'non-modal cookie banner is not treated as a modal', B('a') + B('b') + `<div role=dialog aria-label=cookies>${B('ok')}</div>`, r => { expect(names(r)).toEqual(['a', 'b', 'ok']); expect(r.startedInDialog).toBe(false); }],
  ['A8', 'non-modal dialog first, user was elsewhere', `<div role=dialog aria-label=chat>${B('chat')}</div>` + B('a') + B('b'), r => expect(names(r)).toEqual(['chat', 'a', 'b']), { before: p => p.getByText('b').focus() }],
  // Special controls
  ['A9', 'date input has several stops', '<input type=date aria-label=d>' + B('z'), r => { expect(r.end.reason).toBe('left page'); expect(names(r).at(-1)).toBe('z'); }],
  ['A9', 'iframe content', B('a') + `<iframe title=f srcdoc="<button>i1</button><button>i2</button>"></iframe>` + B('z'), r => { expect(names(r)).toEqual(['a', 'i1', 'i2', 'z']); expect(r.end.reason).toBe('left page'); expect(r.stops.map(s => s.focus.indicator)).toEqual(Array(4).fill('visible change')); }],
  ['A9', 'iframe from another site', '<iframe title=ext src="http://other.test/"></iframe>' + B('z'), r => expect(names(r)).toEqual(['pay', 'z'])],
  ['A9', 'radio group is one stop', '<input type=radio name=r aria-label=r1><input type=radio name=r aria-label=r2 checked>' + B('z'), r => expect(names(r)).toEqual(['r2', 'z'])],
  ['A10', 'open shadow DOM', `<x-a></x-a><x-a></x-a><script>customElements.define('x-a',class extends HTMLElement{constructor(){super();this.attachShadow({mode:'open'}).innerHTML='<button>s1</button><button>s2</button>'}})</script>` + B('z'), async (r, page) => { expect(names(r)).toEqual(['s1', 's2', 's1', 's2', 'z']); for (const s of r.stops) expect(await page.locator(s.selector).count(), s.selector).toBe(1); expect(new Set(r.stops.map(s => s.selector)).size).toBe(5); }],
  ['A10', 'nested shadow DOM', `<x-o></x-o><script>customElements.define('x-i',class extends HTMLElement{constructor(){super();this.attachShadow({mode:'open'}).innerHTML='<button>deep</button>'}});customElements.define('x-o',class extends HTMLElement{constructor(){super();this.attachShadow({mode:'open'}).innerHTML='<x-i></x-i>'}})</script>`, async (r, page) => { expect(names(r)).toEqual(['deep']); expect(await page.locator(r.stops[0].selector).count()).toBe(1); }],
  // Focus indicator
  ['C1', 'no indicator: outline removed', '<style>.n:focus{outline:none}</style>' + B('n', 'class=n') + B('y'), r => { expect(ind(r, 'n').indicator).toBe('none visible'); expect(ind(r, 'y').indicator).toBe('visible change'); }],
  ['C1', 'no indicator: link and transparent outline', '<style>a:focus{outline:2px solid transparent}</style><a href="#">n</a>', r => expect(ind(r, 'n').indicator).toBe('none visible')],
  ['C1', 'no indicator beside an endless animation', '<style>.n:focus{outline:none}@keyframes s{to{transform:rotate(360deg)}}i{display:inline-block;width:14px;height:14px;border:3px solid red;border-top-color:blue;animation:s 1s linear infinite}</style>' + B('n', 'class=n') + '<i></i>', r => expect(ind(r, 'n').indicator).toBe('none visible')],
  ['C2', 'shadow, border, background, underline', '<style>*:focus{outline:none!important}.s:focus{box-shadow:0 0 0 3px blue}.b:focus{border-color:red}.g:focus{background:#ff0}.u{text-decoration:none}.u:focus{text-decoration:underline}</style>' + B('s', 'class=s') + B('b', 'class=b') + B('g', 'class=g') + '<a href="#" class=u>u</a>', r => { for (const n of 's b g u'.split(' ')) expect(ind(r, n).indicator, n).toBe('visible change'); }],
  ['C2', 'indicator drawn on a wrapper or sibling', '<style>input{position:absolute;opacity:0}input:focus+span{outline:3px solid blue}.w:focus-within{background:#ff0}button:focus{outline:none}</style><label><input type=checkbox aria-label=c><span>c</span></label><div class=w style="padding:12px">' + B('w') + '</div>', r => { expect(ind(r, 'c').indicator).toBe('visible change'); expect(ind(r, 'w').indicator).toBe('visible change'); }],
  ['C2', 'skip link that appears on focus', '<style>.k{position:absolute;left:-999px}.k:focus{left:8px;top:8px}</style><a class=k href="#m">skip</a><p style="margin-top:60px">' + B('a') + '</p>', r => expect(ind(r, 'skip').indicator).toBe('visible change')],
  ['C3', 'slow focus transition', '<style>button{outline:0 solid blue;transition:outline-width .6s}button:focus{outline-width:6px}</style>' + B('t') + B('u'), r => { expect(ind(r, 't').indicator).toBe('visible change'); expect(ind(r, 't').outline).toContain('6px'); }],
  ['C3', 'smooth scrolling', '<style>html{scroll-behavior:smooth}</style>' + B('a') + '<div style="height:3000px"></div>' + B('far'), r => { expect(ind(r, 'far').indicator).toBe('visible change'); const s = r.stops[1]; expect(s.box.y).toBeGreaterThan(0); expect(s.box.y + s.box.height).toBeLessThanOrEqual(720); }],
  ['C4', "neighbour's ring is not counted", '<style>button{margin:0}.r:focus{outline:4px solid red;outline-offset:3px}.n:focus{outline:none}</style>' + B('r1', 'class=r') + B('n', 'class=n') + B('r2', 'class=r'), r => { expect(ind(r, 'n').indicator).toBe('none visible'); expect(ind(r, 'r1').indicator).toBe('visible change'); }],
  ['C4', 'ring that stays after blur', '<style>.k{outline:2px solid blue}</style>' + B('a') + B('k', 'onfocus="this.className=\'k\'"'), r => expect(ind(r, 'k').indicator).toBe('stays after blur')],
  ['C5', 'inside a scrolling panel', '<style>.n:focus{outline:none}</style><div style="height:150px;overflow:auto">' + B('a') + '<div style="height:600px"></div>' + B('n', 'class=n') + '<div style="height:300px"></div>' + B('c') + '</div>', r => { expect(ind(r, 'n').indicator).toBe('none visible'); expect(ind(r, 'c').indicator).toBe('visible change'); }],
  ['C5', 'nested panels in both directions', '<div style="height:300px;overflow:auto"><div style="height:500px"></div><div style="width:300px;overflow:auto"><div style="width:1500px;display:flex;justify-content:space-between">' + B('l') + B('r') + '</div></div></div>', r => { for (const n of ['l', 'r']) expect(ind(r, n).indicator).toBe('visible change'); }],
  ['C6', 'covered by a sticky footer', '<style>footer{position:fixed;bottom:0;left:0;right:0;height:200px;background:#ccc}</style><div style="height:1000px"></div>' + B('u') + '<div style="height:10px"></div><footer>f</footer>', r => expect(ind(r, 'u').coveredBy).toContain('footer')],
  ['C6', 'not covered: icon inside, label around, header elsewhere', '<header style="position:sticky;top:0;height:40px;background:#ccc">h</header><button aria-label=i><svg width=20 height=20><rect width=20 height=20 /></svg></button><label><input type=checkbox> lab</label>', r => { for (const s of r.stops) expect(s.focus.coveredBy).toBeNull(); }],
  ['C7', 'contrast of the change', '<body style="background:#fff"><style>button{border:0;background:#fff;color:#fff}.d:focus{outline:6px solid #000}.l:focus{outline:6px solid #ddd}</style>' + B('d', 'class=d style="margin:20px"') + B('l', 'class=l style="margin:20px"'), r => { expect(ind(r, 'd').changeContrast).toBeGreaterThan(20); expect(ind(r, 'l').changeContrast).toBeLessThan(1.5); }],
  ['C7', 'contrast on a dark theme', '<body style="background:#111"><style>button{border:0;background:#111;margin:20px}.y:focus{outline:6px solid #ff0}</style>' + B('y', 'class=y'), r => expect(ind(r, 'y').changeContrast).toBeGreaterThan(12)],
  ['C8', 'high-density screen', '<style>.n:focus{outline:none}</style>' + B('a') + B('n', 'class=n') + B('c'), r => { expect(ind(r, 'a').indicator).toBe('visible change'); expect(ind(r, 'n').indicator).toBe('none visible'); }, { use: { deviceScaleFactor: 2 } }],
  ['C8', 'narrow viewport (400% zoom equivalent)', '<style>.n:focus{outline:none}</style>' + B('a') + '<div style="height:900px"></div>' + B('n', 'class=n') + B('c'), r => { expect(r.viewport.width).toBe(320); expect(ind(r, 'n').indicator).toBe('none visible'); expect(ind(r, 'c').indicator).toBe('visible change'); }, { use: { viewport: { width: 320, height: 256 } } }],
  // Metadata
  ['D1', 'role and name sources', '<label>lab<input></label><button aria-label="Close: now"><svg></svg></button><img><a href="#"><img alt="Home" src=""></a><div role=switch tabindex=0 aria-checked=true aria-label=sw></div>', r => expect(r.stops.map(s => s.aria)).toEqual(['textbox "lab"', 'button "Close: now"', 'link "Home"', 'switch "sw" [checked]'])],
  ['D1', 'typed values are not written to the report', '<label>Member<input value="SECRET-123"></label><label>Notes<textarea>SECRET-456</textarea></label>', r => expect(JSON.stringify(r)).not.toContain('SECRET')],
  ['D2', 'missing names flagged', '<button><svg width=10 height=10></svg></button><input><button>ok</button>', r => expect(r.counts.noName).toBe(2)],
  ['D2', 'named controls not flagged', '<input placeholder=p><button title=t></button><select aria-label=s><option>x</select>', r => expect(r.counts.noName).toBe(0)],
  ['D2', 'summary is named by its text', '<details><summary>More: info</summary>x</details>', r => expect(r.counts.noName).toBe(0)],
  ['D3', 'selectors are unique with duplicate ids', '<div id=x>' + B('a', 'id=dup') + '</div><div>' + B('b', 'id=dup') + '</div>', async (r, page) => { for (const s of r.stops) { expect(await page.locator(s.selector).count(), s.selector).toBe(1); } expect(await page.locator(r.stops[1].selector).textContent()).toBe('b'); }],
  ['D3', 'selectors with odd ids and lists', '<ul><li>' + B('a') + '<li>' + B('b') + '</ul>' + B('c', 'id="1:a.b"'), async (r, page) => { for (const [i, n] of ['a', 'b', 'c'].entries()) expect(await page.locator(r.stops[i].selector).textContent()).toBe(n); }],
  ['D4', 'jumps', '<div style="display:flex;flex-direction:row-reverse;justify-content:flex-end">' + B('right') + B('left') + '</div>' + B('below'), r => expect(r.stops.map(s => s.jump)).toEqual([null, 'left', null])],
  ['D4', 'upward jump', '<div style="display:flex;flex-direction:column-reverse">' + B('bottom') + B('top') + '</div>', r => expect(r.stops[1].jump).toBe('up')],
  ['D5', 'mouse-only controls listed', B('a') + '<div onclick="1" style="cursor:pointer">card</div>', r => expect(r.clickableNotReached.map(c => c.text)).toEqual(['card'])],
  ['D5', 'arrow-key items are not listed as missed', '<style>[role=option]{cursor:pointer}</style><ul role=listbox aria-label=l><li role=option tabindex=0>o1<li role=option tabindex=-1>o2<li role=option tabindex=-1>o3</ul>', r => { expect(r.clickableNotReached).toEqual([]); expect(r.arrowKeyItems).toBe(2); }],
  ['D5', 'toolbar and grid items count as arrow-key items', '<style>a{cursor:pointer}</style><div role=toolbar aria-label=t><a href="#">x</a><a href="#" tabindex=-1>y</a></div><table role=grid><tr><td><a href="#">g</a><td><a href="#" tabindex=-1>h</a></table>', r => { expect(r.clickableNotReached).toEqual([]); expect(r.arrowKeyItems).toBe(2); }],
  ['D5', 'hidden clickables are not listed', '<style>i{cursor:pointer}</style>' + B('a') + '<details><summary>s</summary><i>in closed details</i></details><div style="visibility:hidden"><i>v</i></div><div style="display:none"><i>d</i></div><div inert style="opacity:0"><i>o</i></div>', r => expect(r.clickableNotReached).toEqual([])],
  // Safety and operation
  ['E1', 'strict CSP with Trusted Types', B('a') + B('b'), r => expect(r.stops.length).toBe(2), { csp: "default-src 'none'; style-src 'none'; require-trusted-types-for 'script'" }],
  ['E1', 'CSP without inline styles', '<p>x</p>' + B('a'), r => expect(r.stops.length).toBe(1), { csp: "default-src 'self'" }],
  ['E3', 'control removed when it gets focus', B('a') + B('gone', 'onfocus="setTimeout(()=>this.remove(),400)"') + B('z'), r => expect(names(r)).toContain('z')],
  ['E3', 'page re-renders on focus', '<div id=r></div>' + `<script>const f=()=>{r.innerHTML='<button>x</button><button>y</button>'};f();document.addEventListener('focusin',e=>{if(e.target.textContent==='y')setTimeout(f,300)})</script>` + B('z'), r => expect(r.stops.length).toBeGreaterThanOrEqual(2)],
];

const seen: Record<string, number> = {};
for (const [id, title, html, check, opt = {}] of cases) {
  const k = `${id}.${seen[id] = (seen[id] ?? 0) + 1}`;
  test.describe(() => {
    if (opt.use) test.use(opt.use);
    test(`${k} ${title}`, async ({ page }, info) => {
      const dir = info.outputPath('cap'); (page as any).__dir = dir;
      await page.route('http://fixture.test/**', r => r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>t</title>${html}`, headers: opt.csp ? { 'content-security-policy': opt.csp } : {} }));
      await page.route('http://other.test/**', r => r.fulfill({ contentType: 'text/html', body: '<button>pay</button>' }));
      await page.goto('http://fixture.test/');
      await opt.before?.(page);
      const dom = await page.evaluate(() => document.documentElement.outerHTML);
      const r = await captureTabStops(page, { outDir: dir, ...opt.options });
      await check(r, page, dir);
      for (const f of [...r.stops.flatMap(s => Object.values(s.images)), r.overview, r.contactSheet]) if (f) expect(existsSync(`${dir}/${f}`), f).toBe(true);
      if (!['E3', 'C4'].includes(id)) expect((await page.evaluate(() => document.documentElement.outerHTML)).replaceAll(' style=""', ''), 'page left as found').toBe(dom);
    });
  });
}
