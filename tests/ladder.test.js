// Sanity check of the adaptive strength ladder: a higher-rated bot setting should beat a lower one.
global.self = global;
global.ChessCore = require('../shocker_chess/static/js/chess-core.js');
global.ShockerBook = require('../shocker_chess/static/js/book.js');
global.ShockerCoach = require('../shocker_chess/static/js/coach.js');
const C = global.ChessCore;
const P = require('../shocker_chess/static/js/profile.js');
const { Engine } = require('../shocker_chess/static/js/engine.js');
let seed = parseInt(process.env.SEED || '3', 10);
Math.random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x80000000; };

function move(eng, L, moves, prof, pos) {
  const book = L.noise < 100 ? P.chooseBookMove(prof, pos, moves.length, false) : null;
  if (book) return book;
  if (L.careless && moves.length >= 8 && Math.random() < L.careless) return eng.go({ moves, timeMs: 200, maxDepth: 1, noise: 160 }).best;
  return eng.go({ moves, timeMs: L.timeMs, maxDepth: L.maxDepth, noise: L.noise }).best;
}
function game(rWhite, rBlack) {
  const Ls = [P.adaptiveParams(rWhite), P.adaptiveParams(rBlack)];
  const engs = [new Engine(), new Engine()];
  const prof = P.emptyProfile();
  const p = new C.Position(); const moves = [];
  while (moves.length < 200) {
    const st = p.status(); if (st.over) return st.result;
    const u = move(engs[p.side], Ls[p.side], moves, prof, p);
    p.make(p.uciToMove(u)); moves.push(u);
  }
  return '1/2-1/2';
}
const pairs = (process.env.PAIRS || '1000:1500,1500:2000,2000:2600').split(',').map((x) => x.split(':').map(Number));
const N = parseInt(process.env.GAMES || '4', 10);
let ok = true;
for (const [lo, hi] of pairs) {
  let hiScore = 0;
  for (let i = 0; i < N; i++) {
    const hiWhite = i % 2 === 0;
    const r = hiWhite ? game(hi, lo) : game(lo, hi);
    hiScore += r === '1/2-1/2' ? 0.5 : (r === '1-0') === hiWhite ? 1 : 0;
  }
  console.log(`≈${hi} vs ≈${lo}: ${hiScore}/${N}`);
  if (hiScore <= N / 2) ok = false;
}
console.log(ok ? 'LADDER OK' : 'LADDER CHECK FAILED');
process.exit(ok ? 0 : 1);
