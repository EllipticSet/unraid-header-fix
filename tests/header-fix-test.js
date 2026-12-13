// The page script rewrites only unraid.net home links in the header logo and keeps watching the DOM.
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const page = fs.readFileSync('src/usr/local/emhttp/plugins/header-fix/HeaderFix.page', 'utf8');
assert.match(page, /^Menu="Buttons:299"\nLink="nav-user"\n---\n<script>\n/);
// The tooltip names the Start Page; Unraid's PHP fills it in, here with "Dashboard".
const TITLE_PHP = `<?=json_encode('Go to '._(($var['START_PAGE'] ?? '') ?: 'Main'), JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT|JSON_UNESCAPED_UNICODE)?>`;
const rawScript = page.split('<script>\n')[1].split('</script>')[0];
assert.ok(rawScript.includes(`const LOGO_TITLE = ${TITLE_PHP};`), 'Start Page tooltip');
assert.equal(rawScript.split('<?').length, 2, 'Only the tooltip is filled in by PHP');
const script = rawScript.replace(TITLE_PHP, '"Go to Dashboard"');

// The legacy header on phones: taps on the logo pass through #UserProfile, which also fits the screen.
const style = page.split('<style>\n')[1].split('</style>')[0].replace(/\/\*[\s\S]*?\*\//g, '');
// Safari: the hand cursor stays on the rewritten logo link and its contents.
assert.match(style, /a\[data-header-fix\],\s*a\[data-header-fix\] \* \{\s*cursor: pointer !important;\s*\}/);
assert.match(style, /@media \(max-width: 767px\) \{\s*#header #UserProfile \{\s*min-width: 0;\s*pointer-events: none;\s*\}\s*#header #UserProfile > \* \{\s*pointer-events: auto;\s*\}\s*\}/);

const VISIT = 'Visit Unraid website', START = 'Go to Dashboard';
let sets = 0;
const link = href => ({
  href, attrs: { target: '_blank', rel: 'noopener', title: VISIT, 'aria-label': VISIT },
  getAttribute(name) { return name in this.attrs ? this.attrs[name] : null; },
  setAttribute(name, value) { sets++; this.attrs[name] = String(value); },
  hasAttribute(name) { return name in this.attrs; },
  removeAttribute(name) { delete this.attrs[name]; },
});
const rewritten = { title: START, 'aria-label': START, 'data-header-fix': '' };
let links = [], selectors = null, observed = null, observerCallback = null, frames = [];
const context = {
  URL,
  document: {
    documentElement: {},
    querySelectorAll: selector => { selectors = selector; return links; },
  },
  MutationObserver: class { constructor(cb) { observerCallback = cb; } observe(target, options) { observed = [target, options]; } },
  requestAnimationFrame: fn => frames.push(fn),
};

const legacy = link('https://unraid.net'), rc2 = link('https://unraid.net/'), docs = link('https://docs.unraid.net/x');
const deep = link('https://unraid.net/blog'), query = link('https://unraid.net/?ref=x'), broken = link('not a url');
links = [legacy, rc2, docs, deep, query, broken];
vm.runInNewContext(script, context);

for (const selector of ['unraid-header-os-version a[href]', 'unraid-header .uh-logo-block a[href]',
  'unraid-header a.uh-logo', '.unraid-header-boot-logo a']) {
  assert.ok(selectors.split(', ').includes(selector), selector);
}
for (const l of [legacy, rc2]) assert.deepEqual([l.href, l.attrs], ['/', rewritten]);
for (const l of [docs, deep, query, broken]) {
  assert.equal(l.attrs.target, '_blank', l.href);
  assert.equal(l.attrs.title, VISIT, l.href);
}
assert.equal(docs.href, 'https://docs.unraid.net/x');
assert.equal(observed[0], context.document.documentElement);
assert.deepEqual({ ...observed[1], attributeFilter: [...observed[1].attributeFilter] },
  { childList: true, subtree: true, attributes: true, attributeFilter: ['href', 'title', 'aria-label'] });

// The mounted Vue logo replaces the boot placeholder; several mutations share one frame.
const mounted = link('https://unraid.net');
links = [mounted];
observerCallback(); observerCallback();
assert.equal(frames.length, 1);
frames.shift()();
assert.deepEqual([mounted.href, mounted.attrs], ['/', rewritten]);

// The header sets its tooltip again on a link already rewritten: it is replaced again.
mounted.attrs.title = VISIT; mounted.attrs['aria-label'] = VISIT;
observerCallback(); frames.shift()();
assert.deepEqual([mounted.href, mounted.attrs], ['/', rewritten]);
// Nothing changed since: no attribute is written, so the observer does not loop.
sets = 0; observerCallback(); frames.shift()();
assert.equal(sets, 0);
observerCallback();
assert.equal(frames.length, 1, 'A new frame is scheduled after the previous one ran');
console.log('Header logo links and tooltips are rewritten on load and after mount; other links stay unchanged; the phone tap fix is in place.');
