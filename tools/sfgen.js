#!/usr/bin/env node
// Training-data generator for the neural evaluation: Stockfish plays itself from
// randomised openings at a fixed depth; every quiet position it searched is written
// with its score (white's view, centipawns) and the final game result.
//   node tools/sfgen.js --sf <stockfish> --depth 9 --games 1000 --seed 1 > out.txt
// Output lines: <fen>;<cp>;<result 1|0.5|0 for white>
const { spawn } = require('child_process');
const C = require('../shocker_chess/static/js/chess-core.js');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const DEPTH = +arg('depth', 9), GAMES = +arg('games', 1000), SF = arg('sf', '/usr/games/stockfish');
let seed = +arg('seed', 1) >>> 0;
const rand = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

class UCI {
  constructor(bin) {
    this.p = spawn(bin, [], { stdio: ['pipe', 'pipe', 'ignore'] });
    this.buf = ''; this.w = null; this.last = null;
    this.p.stdout.on('data', (d) => {
      this.buf += d; let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i); this.buf = this.buf.slice(i + 1);
        if (line.startsWith('info') && line.includes(' score ') && !line.includes('bound')) {
          const m = line.match(/score (cp|mate) (-?\d+)/);
          if (m) this.last = m[1] === 'cp' ? +m[2] : (+m[2] > 0 ? 30000 : -30000);
        }
        if (this.w && this.w.re.test(line)) { const w = this.w; this.w = null; w.res(line); }
      }
    });
  }
  send(s) { this.p.stdin.write(s + '\n'); }
  wait(re) { return new Promise((res) => { this.w = { re, res }; }); }
}

(async () => {
  const sf = new UCI(SF);
  sf.send('uci'); await sf.wait(/^uciok/);
  sf.send('setoption name Threads value 1'); sf.send('setoption name Hash value 16');
  sf.send('isready'); await sf.wait(/^readyok/);
  for (let g = 0; g < GAMES; g++) {
    const p = new C.Position();
    // Random opening: 6-10 plies of uniformly random legal moves.
    const nr = 6 + Math.floor(rand() * 5);
    let ok = true;
    for (let k = 0; k < nr; k++) {
      const ms = p.legalMoves();
      if (!ms.length) { ok = false; break; }
      p.make(ms[Math.floor(rand() * ms.length)]);
    }
    if (!ok || p.status().over) continue;
    sf.send('ucinewgame');
    const recs = [];
    let result = null, bigStreak = 0, drawStreak = 0;
    for (let ply = 0; ply < 400; ply++) {
      const st = p.status();
      if (st.over) { result = st.result === '1-0' ? 1 : st.result === '0-1' ? 0 : 0.5; break; }
      sf.last = null;
      sf.send('position fen ' + p.fen());
      sf.send('go depth ' + DEPTH);
      const bm = (await sf.wait(/^bestmove/)).split(/\s+/)[1];
      const sc = sf.last;
      const m = p.uciToMove(bm);
      if (!m || sc == null) break;
      const wsc = p.side === C.WHITE ? sc : -sc;
      const quiet = !p.inCheck() && !(C.mFlags(m) & 1) && !C.mPromo(m);
      if (quiet && Math.abs(sc) < 3000) recs.push(p.fen() + ';' + wsc);
      // Adjudication: decisive score for 6 plies, or near-zero score for 16 plies late in the game.
      bigStreak = Math.abs(sc) > 1000 ? bigStreak + 1 : 0;
      if (bigStreak >= 6) { result = wsc > 0 ? 1 : 0; break; }
      drawStreak = ply > 80 && Math.abs(sc) < 8 ? drawStreak + 1 : 0;
      if (drawStreak >= 16) { result = 0.5; break; }
      // Occasional random move early on for variety (not recorded as best play).
      if (ply < 20 && rand() < 0.06) {
        const ms = p.legalMoves();
        p.make(ms[Math.floor(rand() * ms.length)]);
      } else p.make(m);
    }
    if (result == null) result = 0.5;
    if (recs.length) process.stdout.write(recs.map((r) => r + ';' + result).join('\n') + '\n');
  }
  sf.send('quit');
})();
