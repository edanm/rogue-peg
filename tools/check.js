#!/usr/bin/env node
// node tools/check.js levels     codes and level generation
// node tools/check.js replays    undo and replays
// node tools/check.js physics    nothing but bounces and gravity may accelerate a ball upwards
// node tools/check.js play D N   win rates of three bots on difficulty D (0-7), N games each
const core = require('./core'), Core = core.current(), [mode, D, N] = [process.argv[2] || 'levels', +process.argv[3] || 0, +process.argv[4] || 12];
const rnd = Core.rngFrom(4321 + D), P = Core.PATTERNS.length, DN = Core.DIFFS.length;
const any = (o = {}) => ({ size: rnd.int(0, 2), diff: rnd.int(0, DN - 1), pattern: rnd.int(1, P), mask: rnd.int(0, 255), seed: rnd.int(0, Core.SEEDS - 1), ...o });
let bad = 0; const fail = m => { if (bad++ < 25) console.log('FAIL', m); };
const finish = g => { let n = 0; while (g.phase === 'fly' || g.phase === 'clear') { g.step(); if (++n > 240 * 90) { fail('endless shot ' + g.level.code); break; } } return n; };
const idle = (g, n) => { for (let i = 0; i < n; i++) g.step(); };

function randomAim(g, tries) {
  let best = -1, ba = 0;
  for (let k = 0; k < tries; k++) { g.setAngle(rnd.range(-1.5, 1.5)); const e = g.predict().end, v = (e && !e.rim ? (e.type === 'orange' ? 3 : e.power ? 2 : e.type === 'steel' ? 0.5 : 1) : 0) + rnd() * 0.5; if (v > best) { best = v; ba = g.angle; } }
  return ba;
}
// Looks ahead by really firing each candidate and undoing it: roughly a very good player.
function expertAim(g, tries) {
  let best = -1e9, ba = 0; const log = g.log.slice(), since = g.since, undos = g.undos, h = g.hash();
  for (let k = 0; k < tries; k++) {
    g.setAngle(rnd.range(-1.5, 1.5)); const a = g.angle, b0 = g.ballsLeft; g.fire(); finish(g);
    const v = -g.goalsLeft * 10 - g.pegs.filter(p => p.armor).length * 5 + (g.ballsLeft - b0) * 25 + (g.phase === 'won' ? 1e4 : 0) + rnd();
    g.undo(); if (g.hash() !== h) fail('undo did not restore the state ' + g.level.code);
    if (v > best) { best = v; ba = a; }
  }
  g.log = log; g.since = since; g.undos = undos; g.events.length = 0;
  return ba;
}

if (mode === 'levels') {
  for (let i = 0; i < 20000; i++) {
    const c = any(), s = Core.encode(c), d = Core.decode(s); if (!d || Object.keys(c).some(k => c[k] !== d[k])) fail('code round trip ' + s);
  }
  console.log('pattern      pegs S / M / L (steel)');
  for (let p = 1; p <= P; p++) {
    let row = Core.PATTERNS[p - 1].name.padEnd(11);
    for (let size = 0; size < 3; size++) {
      let lo = 1e9, hi = 0, st = 0, ms = 0;
      for (let i = 0; i < 8; i++) {
        const c = any({ size, pattern: p, diff: i % DN }), t0 = performance.now(), L = Core.generate(c); ms = Math.max(ms, performance.now() - t0);
        const live = L.pegs.filter(q => q.type !== 'steel').length; lo = Math.min(lo, live); hi = Math.max(hi, live); st = Math.max(st, L.pegs.length - live);
        if (JSON.stringify(L) !== JSON.stringify(Core.generate(c))) fail('not deterministic ' + L.code);
        if (L.pegs.filter(q => q.type === 'orange').length !== L.goals || L.goals < 5) fail(`goals ${L.goals} ` + L.code);
        const pts = q => q.hx || q.hy ? [-1, 0, 1].map(k => [q.x + q.hx * k, q.y + q.hy * k]) : [[q.x, q.y]];
        for (const t of [0, 1.7, 5.3, 21]) { Core.placePegs(L.pegs, t); L.pegs.forEach((a, ai) => {
          if (!(a.x > 5 && a.x < L.W - 5 && a.y > 95 && a.y < L.H - 55)) fail('out of bounds ' + L.code);
          if (a.orbit || a.slide) L.pegs.forEach((b, bi) => { if (ai !== bi && !(a.wall && b.wall) && pts(a).some(u => pts(b).some(v => Math.hypot(u[0] - v[0], u[1] - v[1]) < a.r + b.r - 2))) fail(`pegs overlap in motion: ${Core.PATTERNS[p - 1].name} ${L.code}`); });
        }); }
      }
      row += `  ${lo}-${hi} (${st}) ${ms.toFixed(0)}ms`;
    }
    console.log(row);
  }
} else if (mode === 'replays') {
  // Games full of undos, mid-shot stops and odd timings must replay to the identical state.
  let games = 0, undos = 0, len = 0, jumps = 0;
  for (let i = 0; i < 69; i++) {
    const g = new Core.Game(any({ mask: 255, pattern: 1 + i % P, diff: i % DN }));
    for (let s = 0; s < 14 && g.phase !== 'won'; s++) {
      idle(g, rnd.int(0, 400)); if (rnd() < 0.3) g.predict();
      if (g.phase === 'aim') { g.setAngle(rnd.range(-1.6, 1.6)); g.fire(); }
      if (rnd() < 0.25) idle(g, rnd.int(1, 500)); else finish(g);
      while (rnd() < 0.3 && g.undo()) undos++;
      if (g.phase === 'fly' && rnd() < 0.7) finish(g);
    }
    const str = Core.encodeReplay(g), r = Core.decodeReplay('look at this: ' + str.replace(/(.{70})/g, '$1\n') + '\n'), pl = r && new Core.Player(r); games++; len = Math.max(len, str.length);
    if (!r) { fail('replay did not decode'); continue; }
    while (pl.step()) { /* run */ }
    if (pl.diverged || pl.game.hash() !== g.hash() || pl.game.score !== g.score || pl.game.undos !== g.undos) fail(`replay differs ${g.level.code} ${JSON.stringify(pl.diverged)}`);
    // Jumping to a point must give the same state as playing up to it.
    const tape = new Core.Tape(r), straight = new Core.Player(r), stops = []; while (straight.step()) if (straight.game.phase === 'fly' && rnd() < 0.001) stops.push([straight.clock, straight.game.hash()]);
    if (Math.abs(straight.clock - tape.length) > 0.01) fail(`timeline length ${tape.length} but played ${straight.clock}`);
    for (const [c, h] of stops.sort(() => rnd() - 0.5).slice(0, 12)) { tape.seek(c); if (['fly', 'clear'].includes(tape.player.game.phase) && tape.player.game.hash() !== h) fail(`seek to ${c.toFixed(2)} differs ${g.level.code}`); jumps++; }
    tape.seek(tape.length); while (tape.player.step()) { /* finish */ } if (tape.player.game.hash() !== g.hash() || tape.player.diverged) fail('seek to the end differs');
    const k = rnd.int(4, str.length - 1); if (Core.decodeReplay(str.slice(0, k) + (str[k] === 'A' ? 'B' : 'A') + str.slice(k + 1))) { if (k < str.length - 1) fail('damaged replay accepted'); }
    if (Core.decodeReplay(str.slice(0, -9))) fail('cut replay accepted');
  }
  console.log(`replays: ${games} games, ${undos} undos, ${jumps} jumps, longest string ${len} characters`);
} else if (mode === 'physics') {
  // Watches every ball on every step. Without a contact, vertical speed may only change by gravity.
  let touch = false, shots = 0, longest = 0; const c0 = Core.Game.prototype.collide, m0 = Core.Game.prototype.moveBall;
  Core.Game.prototype.collide = function (b, p, h) { const { x, y, vx, vy } = b; c0.call(this, b, p, h); if (b.x !== x || b.y !== y || b.vx !== vx || b.vy !== vy) touch = true; };
  Core.Game.prototype.moveBall = function (b, r, h) { const vy = b.vy; touch = false; m0.call(this, b, r, h); if (!touch && b.y > b.r + 0.01 && b.vy < vy - 0.01) fail(`ball pulled up in flight ${this.level.code} t ${this.t}`); b.seen = b.vy; };
  for (let i = 0; i < 90; i++) {
    const g = new Core.Game(any({ size: i % 2, diff: i % DN, pattern: 1 + i % P, mask: i % 3 ? 255 : 64 }));
    while (g.phase === 'aim' && g.shots < 10) { idle(g, rnd.int(0, 200)); g.setAngle(i % 5 ? rnd.range(-1.5, 1.5) : 0); g.fire(); shots++; let n = 0; while (g.phase === 'fly' || g.phase === 'clear') { g.step(); n++; for (const b of g.balls) if (b.seen !== undefined && b.y > 0 /* not a ghost re-entering */ && b.vy < b.seen - 0.01) fail(`ball thrown up outside a bounce ${g.level.code} t ${g.t}`); if (n > 240 * 90) { fail('endless'); break; } } longest = Math.max(longest, n * Core.DT); g.events.length = 0; }
  }
  console.log(`physics: ${shots} shots, longest ${longest.toFixed(0)}s`);
} else {
  let out = Core.DIFFS[D].name.padEnd(10);
  for (const [name, aim] of [['casual', g => randomAim(g, 2)], ['careful', g => randomAim(g, 12)], ['expert', g => expertAim(g, 8)]]) {
    let w = 0, left = 0, shots = 0;
    for (let i = 0; i < N; i++) {
      const g = new Core.Game(any({ size: i % 2, diff: D, mask: 255, pattern: 1 + (i * 5 + D) % P }));
      while (g.phase === 'aim' && g.shots < 60) { idle(g, rnd.int(0, 200)); g.setAngle(aim(g)); g.fire(); finish(g); g.events.length = 0; }
      if (g.phase === 'won') w++; else left += g.goalsLeft; shots += g.shots;
    }
    out += ` | ${name} ${String(Math.round(100 * w / N)).padStart(3)}% (left ${(left / Math.max(1, N - w)).toFixed(1)}, ${(shots / N).toFixed(0)} shots)`;
  }
  console.log(out);
}
console.log(bad ? `${bad} FAILURES` : 'ok'); process.exit(bad ? 1 : 0);
