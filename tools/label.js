#!/usr/bin/env node
// Label positions with Stockfish evaluations (white's point of view, centipawns).
//   node tools/label.js --in positions.fen --depth 9 [--shard 0 --shards 4] > labeled.txt
const { spawn } = require('child_process');
const fs = require('fs');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const lines = fs.readFileSync(arg('in'), 'utf8').split('\n').filter(Boolean);
const shard = +arg('shard', 0), shards = +arg('shards', 1), depth = +arg('depth', 9);
const mine = lines.filter((_, i) => i % shards === shard);
const sf = spawn(arg('sf', '/usr/games/stockfish'), [], { stdio: ['pipe', 'pipe', 'ignore'] });
let buf = '', cur = 0, last = null;
const send = (s) => sf.stdin.write(s + '\n');
function next() {
  if (cur >= mine.length) { send('quit'); return; }
  last = null;
  send('position fen ' + mine[cur]);
  send('go depth ' + depth);
}
sf.stdout.on('data', (d) => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (line.startsWith('info') && line.includes(' score ') && !line.includes('lowerbound') && !line.includes('upperbound')) {
      const m = line.match(/score (cp|mate) (-?\d+)/);
      if (m) last = m[1] === 'cp' ? +m[2] : (+m[2] > 0 ? 3000 : -3000);
    } else if (line.startsWith('bestmove')) {
      const fen = mine[cur];
      if (last != null) {
        const white = fen.split(' ')[1] === 'w';
        process.stdout.write(fen + ';' + (white ? last : -last) + '\n');
      }
      cur++; next();
    } else if (line.startsWith('readyok')) next();
  }
});
send('uci'); send('setoption name Threads value 1'); send('setoption name Hash value 16'); send('isready');
