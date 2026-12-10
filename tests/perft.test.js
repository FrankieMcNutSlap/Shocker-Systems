// Validates move generation against known perft counts.
const C = require('../shocker_chess/static/js/chess-core.js');
function perft(p, d) {
  if (d === 0) return 1;
  const buf = new Int32Array(256);
  const n = p.gen(buf, 0, false);
  let c = 0;
  for (let i = 0; i < n; i++) {
    if (!p.makeIfLegal(buf[i])) continue;
    c += perft(p, d - 1);
    p.unmake();
  }
  return c;
}
const cases = [
  [C.START_FEN, [20, 400, 8902, 197281]],
  ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
];
let ok = true;
for (const [fen, counts] of cases) {
  const p = new C.Position(fen);
  counts.forEach((exp, i) => {
    const got = perft(p, i + 1);
    const h0 = [p.hlo, p.hhi].join();
    p.computeHash();
    if ([p.hlo, p.hhi].join() !== h0) { ok = false; console.log('HASH DRIFT', fen); }
    if (got !== exp) { ok = false; console.log('FAIL', fen, 'depth', i + 1, 'got', got, 'exp', exp); }
  });
}
// incremental hash vs recomputed after random play
const p = new C.Position();
for (let i = 0; i < 300; i++) {
  const lm = p.legalMoves(); if (!lm.length) break;
  p.make(lm[(i * 7919) % lm.length]);
  const a = [p.hlo, p.hhi].join(); p.computeHash();
  if (a !== [p.hlo, p.hhi].join()) { ok = false; console.log('hash mismatch at ply', i, p.fen()); break; }
}
// SAN round trip
const q = new C.Position('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
for (const m of q.legalMoves()) { const s = q.moveToSan(m); if (q.sanToMove(s) !== m) { ok = false; console.log('SAN fail', s); } }
// SEE sanity: pawn takes defended knight wins, queen takes defended pawn loses
const s = new C.Position('4k3/8/3p4/4n3/3P4/8/8/4K2Q w - - 0 1');
console.log('SEE dxe5 =', C.see(s, s.uciToMove('d4e5')));
const s2 = new C.Position('4k3/8/3p4/4p3/8/8/8/4K2Q w - - 0 1');
console.log('SEE Qxe5 =', C.see(s2, s2.uciToMove('h1e4')) , C.see(s2, s2.legalMoves().find(m=>s2.moveToUci(m)==='h1h8') || 0));
console.log(ok ? 'ALL PERFT OK' : 'PERFT FAILURES');
process.exit(ok ? 0 : 1);
