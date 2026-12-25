#!/usr/bin/env node
// Measure a Learn practice buddy: play it against another buddy or a raw engine setting of known strength.
//   node tools/buddy-cal.js --buddy buddy100 (--vs-buddy buddy250 | --vs-setting 100) --elo <opponent Elo> --games 40
global.self = global;
global.ChessCore = require('../shocker_chess/static/js/chess-core.js');
global.ShockerCoach = require('../shocker_chess/static/js/coach.js');
global.ShockerBook = require('../shocker_chess/static/js/book.js');
const C = global.ChessCore;
const L = require('../shocker_chess/static/js/learn.js');
const P = require('../shocker_chess/static/js/profile.js');
const { Engine } = require('../shocker_chess/static/js/engine.js');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const B = L.BUDDIES[arg('buddy', 'buddy100')], VSB = arg('vs-buddy', null), VSS = arg('vs-setting', null);
const ELO = +arg('elo', 400), GAMES = +arg('games', 40);
const eng = new Engine();
let seed = 0;
const opp = (pos, moves) => {
  if (VSB) return L.beginnerMove(pos, L.BUDDIES[VSB]);
  const lv = P.rawLadderParams(+VSS);
  const careless = lv.careless && moves.length >= 8 && Math.random() < lv.careless;
  return (careless ? eng.go({ moves, timeMs: 200, maxDepth: 1, noise: 160, noiseSeed: seed }) : eng.go({ moves, timeMs: lv.timeMs, maxDepth: lv.maxDepth, noise: lv.noise, noiseSeed: seed })).best;
};
let w = 0, d = 0, l = 0;
for (let g = 0; g < GAMES; g++) {
  const buddyWhite = g % 2 === 0, p = new C.Position(), moves = [];
  seed = (Math.random() * 0x7fffffff) | 0;
  let res = '1/2-1/2';
  while (moves.length < 400) {
    const st = p.status(); if (st.over) { res = st.result; break; }
    const u = (p.side === C.WHITE) === buddyWhite ? L.beginnerMove(p, B) : opp(p, moves);
    p.make(p.uciToMove(u)); moves.push(u);
  }
  if (res === '1/2-1/2') d++; else if ((res === '1-0') === buddyWhite) w++; else l++;
}
const s = (w + d / 2) / GAMES, pc = Math.min(0.99, Math.max(0.01, s));
console.log(JSON.stringify({ buddy: arg('buddy', 'buddy100'), vs: VSB || 'setting ' + VSS, elo: ELO, games: GAMES, w, d, l, score: s, perf: Math.round(ELO - 400 * Math.log10(1 / pc - 1)) }));
