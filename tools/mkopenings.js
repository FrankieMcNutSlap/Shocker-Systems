#!/usr/bin/env node
// Build a suite of distinct, balanced openings for engine matches.
// Each ply picks at random among Stockfish's MultiPV moves within --margin cp of the best;
// the final position must be within --max cp of equal.
//   node tools/mkopenings.js --sf <stockfish> --count 400 --plies 8 > openings.txt
// Output: one line of space-separated UCI moves per opening.
const { spawn } = require('child_process');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const COUNT = +arg('count', 400), PLIES = +arg('plies', 8), MARGIN = +arg('margin', 30), MAX = +arg('max', 60);
const DEPTH = +arg('depth', 12);
let seed = +arg('seed', 42);
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

const sf = spawn(arg('sf', '/usr/games/stockfish'), [], { stdio: ['pipe', 'pipe', 'ignore'] });
let buf = '', waiter = null, lines = [];
sf.stdout.on('data', (d) => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const l = buf.slice(0, i); buf = buf.slice(i + 1);
    lines.push(l);
    if (waiter && waiter.re.test(l)) { const w = waiter; waiter = null; w.res(); }
  }
});
const send = (s) => sf.stdin.write(s + '\n');
const wait = (re) => new Promise((res) => { waiter = { re, res }; });

async function analyse(moves, multipv) {
  send('setoption name MultiPV value ' + multipv);
  send('position startpos' + (moves.length ? ' moves ' + moves.join(' ') : ''));
  lines = [];
  send('go depth ' + DEPTH);
  await wait(/^bestmove/);
  const best = new Map();
  for (const l of lines) {
    const m = l.match(/ depth (\d+) .*multipv (\d+) score (cp|mate) (-?\d+).* pv (\S+)/);
    if (!m || +m[1] !== DEPTH) continue;
    best.set(+m[2], { cp: m[3] === 'cp' ? +m[4] : (+m[4] > 0 ? 10000 : -10000), mv: m[5] });
  }
  return [...best.values()];
}

(async () => {
  send('uci'); await wait(/^uciok/);
  send('setoption name Threads value 1'); send('isready'); await wait(/^readyok/);
  const seen = new Set();
  let tries = 0;
  while (seen.size < COUNT && tries < COUNT * 5) {
    tries++;
    const moves = [];
    for (let p = 0; p < PLIES; p++) {
      const cands = await analyse(moves, 5);
      if (!cands.length) break;
      const top = cands[0].cp;
      const ok = cands.filter((c) => c.cp >= top - MARGIN);
      moves.push(ok[Math.floor(rand() * ok.length)].mv);
    }
    const key = moves.join(' ');
    if (moves.length < PLIES || seen.has(key)) continue;
    const [fin] = await analyse(moves, 1);
    if (!fin || Math.abs(fin.cp) > MAX) continue;
    seen.add(key);
    process.stdout.write(key + '\n');
  }
  send('quit');
})();
