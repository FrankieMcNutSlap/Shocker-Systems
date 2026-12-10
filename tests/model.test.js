// The user (black) habitually falls for the Scholar's mate. The bot should steer into it
// only when its opponent model is active.
const C = require('../shocker_chess/static/js/chess-core.js');
const { Engine } = require('../shocker_chess/static/js/engine.js');
const fenAfter = (moves) => C.replay(C.START_FEN, moves).fen();
const model = [
  { fen: fenAfter(['e2e4', 'e7e5', 'd1h5']), moves: [{ uci: 'b8c6', n: 4 }] },
  { fen: fenAfter(['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4']), moves: [{ uci: 'g8f6', n: 4 }] },
  { fen: fenAfter(['e2e4', 'e7e5', 'f1c4']), moves: [{ uci: 'b8c6', n: 4 }] },
  { fen: fenAfter(['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5']), moves: [{ uci: 'g8f6', n: 4 }] },
];
const plain = new Engine();
plain.setConfig({ style: { botColor: 0 } });
const r1 = plain.go({ moves: ['e2e4', 'e7e5'], timeMs: 2000 });
const ex = new Engine();
ex.setConfig({ style: { botColor: 0 }, userColor: 1, model, exploitCap: 200 });
const r2 = ex.go({ moves: ['e2e4', 'e7e5'], timeMs: 2000, useModel: true });
console.log('without model:', r1.best, r1.score, r1.pv.join(' '));
console.log('with model   :', r2.best, r2.score, r2.pv.join(' '));
const ok = ['d1h5', 'f1c4'].includes(r2.best);
console.log(ok ? 'MODEL STEERING OK' : 'MODEL STEERING FAILED');
process.exit(ok ? 0 : 1);
