#!/usr/bin/env node
// Generate diverse quiet positions from fast, noisy self-play.
//   node tools/gen-data.js --games 2000 --seed 1 > positions.fen
const C = require('../shocker_chess/static/js/chess-core.js');
const { Engine } = require('../shocker_chess/static/js/engine.js');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const GAMES = +arg('games', 1000);
let seed = +arg('seed', 1);
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x80000000; };
const eng = new Engine();
const out = [];
for (let g = 0; g < GAMES; g++) {
  const p = new C.Position(); const moves = [];
  const randomPlies = 2 + Math.floor(rnd() * 8);
  let ok = true;
  while (moves.length < 260) {
    const legal = p.legalMoves();
    if (!legal.length || p.half >= 100 || p.insufficientMaterial() || p.repetitionCount() >= 3) break;
    let u;
    if (moves.length < randomPlies) u = p.moveToUci(legal[Math.floor(rnd() * legal.length)]);
    else {
      const r = eng.go({ moves, maxDepth: 2 + Math.floor(rnd() * 3), noise: 20 + Math.floor(rnd() * 40), timeMs: 1000 });
      u = r.best;
      if (Math.abs(r.score) > 2500) break; // decided game: stop sampling
    }
    p.make(p.uciToMove(u)); moves.push(u);
    // sample: quiet positions (not in check, no winning capture for the side to move)
    if (moves.length >= 10 && rnd() < 0.12 && !p.inCheck()) {
      const caps = p.legalMoves().filter((m) => C.mFlags(m) & C.FL_CAP);
      if (!caps.some((m) => C.see(p, m) > 0)) out.push(p.fen());
    }
  }
  if (out.length > 5000) { process.stdout.write(out.join('\n') + '\n'); out.length = 0; }
}
if (out.length) process.stdout.write(out.join('\n') + '\n');
