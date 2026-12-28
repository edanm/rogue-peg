#!/usr/bin/env node
// Debug a replay:  node tools/replay.js 'RP1....'   (or a file name, or - for stdin)
// Reruns it on the exact version of the game that recorded it, taken from git if index.html has changed since.
// Options: --current  use index.html as it is now, e.g. to see whether a fix changes the outcome
//          --shot N   print what happens during shot N
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process'), core = require('./core');
const args = process.argv.slice(2), has = f => args.includes(f), shot = has('--shot') ? +args[args.indexOf('--shot') + 1] : 0;
let text = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--shot') || '-';
if (text === '-') text = fs.readFileSync(0, 'utf8'); else if (!text.includes('RP1.') && fs.existsSync(text)) text = fs.readFileSync(text, 'utf8');
const now = core.current(), rp = now.decodeReplay(text);
if (!rp) { console.error('No valid replay in the input: missing, cut short, or altered.'); process.exit(1); }
const hex = v => v.toString(16).padStart(8, '0');
let Core = now, from = 'index.html as it is now';
if (rp.build !== now.build && !has('--current')) {
  Core = null;
  const git = (...a) => execFileSync('git', a, { cwd: path.join(__dirname, '..'), encoding: 'utf8', maxBuffer: 1 << 28 });
  for (const c of git('log', '--all', '--format=%h', '--', 'index.html').trim().split('\n')) {
    const src = core.extract(git('show', `${c}:index.html`));
    if (src && core.fnv(src) === rp.build) { Core = core.load(git('show', `${c}:index.html`)); from = `commit ${c}`; break; }
  }
  if (!Core) { Core = now; from = 'index.html as it is now (NO COMMIT MATCHES the recording version, so it may play out differently)'; }
}
const cfg = Core.decode(rp.code), p = new Core.Player({ ...rp, cfg });
console.log(`Level ${Core.encode(cfg)}: ${Core.PATTERNS[cfg.pattern - 1].name}, ${Core.SIZES[cfg.size].name}, ${Core.DIFFS[cfg.diff].name}`);
console.log(`Recorded by version ${hex(rp.build)}; running on ${from}\n`);
const g = p.game; let printed = 0, crash = null;
const flush = () => { for (; printed < g.log.length; printed++) { const e = g.log[printed]; console.log(`#${String(printed).padEnd(3)} +${(e.d * Core.DT).toFixed(2).padStart(6)}s  ${e.k.padEnd(5)}`, e.k === 'fire' ? `shot ${g.shots}, angle ${(e.angle / 1e5).toFixed(5)}` : e.k === 'end' ? `score ${e.score}, balls ${e.balls}, orange left ${e.goals}, ${g.phase}` : e.k === 'undo' ? `back to before shot ${g.shots + 1}` : e.message || ''); } };
try {
  while (p.step()) {
    flush();
    for (const e of g.events.splice(0)) if (shot && g.shots === shot && !['tick', 'pop'].includes(e.type)) { const b = g.balls[0]; console.log(`       t=${g.t.toFixed(3)} ${e.type}${e.p ? ` peg ${e.p.id} ${e.p.type}${e.p.power ? '/' + e.p.power : ''} at ${e.p.x.toFixed(1)},${e.p.y.toFixed(1)}` : ''}${b ? `  ball ${b.x.toFixed(1)},${b.y.toFixed(1)} v ${b.vx.toFixed(0)},${b.vy.toFixed(0)}` : ''}`); }
  }
} catch (e) { crash = e; }
flush();
console.log(`\nStopped in phase "${g.phase}": score ${g.score}, balls ${g.ballsLeft}, orange left ${g.goalsLeft}, shots ${g.shots}, undos ${g.undos}`);
for (const b of g.balls) console.log('  ball in play:', JSON.stringify(b));
if (p.error) console.log('Recorded error:', p.error);
if (crash) console.log('CRASH REPRODUCED:', crash.stack);
console.log(p.diverged ? `DIVERGED from the recording at entry #${p.diverged.entry} (shot ${p.diverged.shot}): ${p.diverged.what}` : 'Matches the recording exactly.');
