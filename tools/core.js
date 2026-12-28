// Loads the game's core script out of index.html (a path, or HTML text) so it can run in node.
const fs = require('fs');
const extract = html => (html.match(/<script id="core">([\s\S]*?)<\/script>/) || [])[1];
function fnv(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return h >>> 0; }
function load(html) {
  const src = extract(html); if (!src) return null;
  const Core = new Function(src + ';return Core')(); Core.build = fnv(src);
  return Core;
}
module.exports = { load, extract, fnv, current: () => load(fs.readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8')) };
