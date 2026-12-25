// Learn section: every lesson exercise is a legal position, its accepted answers work and wrong moves are
// rejected; the practice bot plays legal games; explanations read sensibly.
global.self = global;
global.ChessCore = require('../shocker_chess/static/js/chess-core.js');
global.ShockerCoach = require('../shocker_chess/static/js/coach.js');
const C = global.ChessCore;
const L = require('../shocker_chess/static/js/learn.js');
let fails = 0;
const check = (c, m) => { if (!c) { fails++; console.log('FAIL ' + m); } };

for (const les of L.LESSONS) {
  les.steps.forEach((st, i) => {
    const where = `${les.id}#${i + 1}`;
    if (!st.fen) { check(st.text, where + ' has text'); return; }
    const pos = new C.Position(st.fen);
    check(pos.fen().split(' ').slice(0, 4).join(' ') === st.fen.split(' ').slice(0, 4).join(' '), where + ' FEN round-trips');
    const legal = pos.legalMoves().map((m) => pos.moveToUci(m));
    check(legal.length > 0, where + ' has legal moves');
    const good = legal.filter((u) => L.checkStep(st, u).ok);
    check(good.length > 0, where + ' is solvable');
    if (st.goal !== 'any') check(good.length < legal.length, where + ' rejects some moves');
    for (const u of st.ok || []) check(legal.some((x) => x.startsWith(u)), `${where} answer ${u} is legal`);
    for (const u of Object.keys(st.wrong || {})) if (u !== 'other') check(legal.includes(u) && !L.checkStep(st, u).ok, `${where} wrong move ${u} is legal and rejected`);
    if (st.hint) check(legal.some((u) => u.startsWith(st.hint)) , `${where} hint square ${st.hint} has a legal move`);
  });
}

// practice bot: legal moves, full games end
let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x80000000; };
const results = {};
for (const key of Object.keys(L.BUDDIES)) {
  for (let g = 0; g < 4; g++) {
    const p = new C.Position();
    for (let i = 0; i < 400; i++) {
      const st = p.status(); if (st.over) { results[st.reason] = (results[st.reason] || 0) + 1; break; }
      const u = L.beginnerMove(p, L.BUDDIES[key], rnd);
      const m = p.uciToMove(u); check(!!m, `${key} plays legal move ${u}`); if (!m) break;
      p.make(m);
    }
  }
}
// buddy takes a hanging queen at least sometimes, buddy400 almost always
const qpos = new C.Position('4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1');
const takes = (key) => { let n = 0; for (let i = 0; i < 200; i++) if (L.beginnerMove(qpos, L.BUDDIES[key], rnd) === 'd1d5') n++; return n; };
const t50 = takes('buddy50'), t400 = takes('buddy400');
check(t50 > 120, 'buddy50 usually takes a free queen (' + t50 + '/200)');
check(t400 >= 190, 'buddy400 almost always takes a free queen (' + t400 + '/200)');

// explanations
const ex = (fen, uci, cls, extra) => L.explainMove(Object.assign({ fenBefore: fen, uci, cls, themes: [], best: null, bestSan: null }, extra || {}), 0);
let e = ex(C.START_FEN, 'g1f3', 'best');
check(/brought your knight out/.test(e.text), 'development explained: ' + e.text);
e = ex('4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1', 'd1d5', 'best');
check(/captured a queen/.test(e.text), 'free capture explained: ' + e.text);
e = ex('4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1', 'e1e2', 'blunder', { best: 'd1d5', bestSan: 'Rxd5' });
check(/could have captured their queen/.test(e.text) && /Rxd5, winning a queen/.test(e.better), 'missed capture explained: ' + e.text + ' / ' + e.better);
e = ex('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8', 'best');
check(/Checkmate/.test(e.head), 'mate explained');
const h = L.headsUp('4k3/8/8/8/8/8/3q4/3RK3 b - - 0 1', 'd2d5');
check(h && /queen on d5 isn't protected/.test(h.text), 'heads-up spots a free piece: ' + (h && h.text));
const h2 = L.headsUp('4k3/8/8/8/1b6/8/8/3QK3 b - - 0 1', 'b4c5');
check(!h2 || h2.kind !== 'warn', 'no false alarm');

console.log('game endings:', JSON.stringify(results));
console.log(fails ? `LEARN TEST FAILED (${fails})` : 'LEARN OK');
process.exit(fails ? 1 : 0);
