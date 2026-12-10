// Full learning loop without a browser: a scripted "human" with fixed habits plays several games
// as Black; the profile learns; the bot should then steer into the human's known blunders.
global.self = global; // let browser modules attach to globals
// reproducible randomness (opening book choices): SEED env var
let seed = parseInt(process.env.SEED || '7', 10);
Math.random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x80000000; };
const C = require('../shocker_chess/static/js/chess-core.js'); global.ChessCore = C;
const Book = require('../shocker_chess/static/js/book.js'); global.ShockerBook = Book;
const Coach = require('../shocker_chess/static/js/coach.js'); global.ShockerCoach = Coach;
const P = require('../shocker_chess/static/js/profile.js');
const { Engine } = require('../shocker_chess/static/js/engine.js');

// Human habits: replies by position; otherwise a weak engine move.
const HABITS = {
  'e2e4': 'e7e5', 'e2e4 e7e5 d1h5': 'b8c6', 'e2e4 e7e5 d1h5 b8c6 f1c4': 'g8f6',
  'e2e4 e7e5 f1c4': 'b8c6', 'e2e4 e7e5 f1c4 b8c6 d1h5': 'g8f6', 'e2e4 e7e5 f1c4 b8c6 d1f3': 'g8f6',
  'e2e4 e7e5 g1f3': 'b8c6', 'e2e4 e7e5 g1f3 b8c6 f1c4': 'g8f6',
};
const human = new Engine();
const coachEng = new Engine();
function humanMove(moves) {
  const h = HABITS[moves.join(' ')];
  const p = C.replay(C.START_FEN, moves);
  if (h && p.uciToMove(h)) return h;
  return human.go({ moves, maxDepth: 2, noise: 60, timeMs: 200 }).best;
}

function playGame(profile, useLearning) {
  const bot = new Engine();
  const st = P.deriveStyle(profile);
  bot.setConfig({ style: { botColor: 0, ...st.style }, userColor: 1, model: useLearning ? P.engineModel(profile, 1) : [], exploitCap: 250 });
  const moves = [], fens = [C.START_FEN];
  const p = new C.Position();
  let alerts = 0;
  while (moves.length < 120) {
    const s = p.status(); if (s.over) break;
    let uci;
    if (p.side === 0) uci = P.botOpeningMove(profile, p, moves.length, useLearning) || bot.go({ moves, timeMs: 400, useModel: useLearning }).best;
    else { if (P.habitAlert(profile, p.key())) alerts++; uci = humanMove(moves); }
    p.make(p.uciToMove(uci)); moves.push(uci); fens.push(p.fen());
  }
  const st2 = p.status();
  const result = st2.over ? st2.result : '1/2-1/2';
  // coach every human move
  const analysis = [];
  const ev = (n) => coachEng.go({ moves: moves.slice(0, n), timeMs: 120, maxDepth: 8 });
  for (let i = 1; i < moves.length; i += 2) {
    const pp = C.replay(C.START_FEN, moves.slice(0, i + 1));
    const after = pp.legalMoves().length ? ev(i + 1) : { best: null, score: pp.inCheck() ? -30000 : 0, mate: pp.inCheck() ? 0 : null, pv: [] };
    analysis.push(Coach.analyzeMove({ fenBefore: fens[i], uci: moves[i], before: ev(i), after, ply: i, history: [] }));
  }
  const game = { id: 'g' + profile.games.length, date: Date.now(), userColor: 1, result, reason: st2.reason, moves, analysis, accuracy: 50, opening: Book.openingName(moves) };
  P.learnFromGame(profile, game);
  return { result, plies: moves.length, alerts, line: moves.slice(0, 8).join(' ') };
}

const profile = P.emptyProfile();
const before = playGame(profile, true); // nothing learned yet
console.log('game 1 (no knowledge):', before);
for (let i = 0; i < 5; i++) console.log('training game', i + 2, playGame(profile, true));
// Controlled comparison from the same trained profile (no further learning):
// how often does the bot land the player in positions where their habit is a known mistake?
const frozen = JSON.stringify(profile);
let withL = 0, withoutL = 0, winsWith = 0, pliesWith = 0, pliesWithout = 0;
for (let i = 0; i < 3; i++) {
  const a = playGame(JSON.parse(frozen), true); withL += a.alerts; winsWith += a.result === '1-0'; pliesWith += a.plies;
  const b = playGame(JSON.parse(frozen), false); withoutL += b.alerts; pliesWithout += b.plies;
}
console.log(`habit-trap hits with exploitation: ${withL}, without: ${withoutL}; avg game length ${Math.round(pliesWith / 3)} vs ${Math.round(pliesWithout / 3)} plies; wins with exploitation ${winsWith}/3`);
const stats = P.computeStats(profile);
console.log('adaptations:', P.deriveStyle(profile, stats).notes.map((n) => n.text));
if (process.env.DUMP_PROFILE) require('fs').writeFileSync(process.env.DUMP_PROFILE, JSON.stringify(profile));
const ok = withL > withoutL && winsWith >= 2;
console.log(ok ? 'LEARNING LOOP OK' : 'LEARNING LOOP CHECK FAILED');
process.exit(ok ? 0 : 1);
