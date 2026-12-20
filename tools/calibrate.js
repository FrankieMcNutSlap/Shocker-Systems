#!/usr/bin/env node
// Calibrate the adaptive ladder: play the bot at ladder rating --rating exactly as the app
// does (same depth, time, noise and careless-move chance) against Stockfish limited to
// --elo with UCI_LimitStrength, and report the bot's performance rating on that scale.
//   node tools/calibrate.js --rating 1500 --elo 1400 --games 40 [--offset 0]
//        [--sf stockfish] [--sfms 1000] [--openings file] [--raw]
//   --vs-rating R2: play the bot at ladder rating R2 instead of Stockfish (perf is then relative to --elo,
//   which should be R2's measured strength); used below Stockfish's 1320 floor.
// --raw uses the uncalibrated ladder (profile.rawLadderParams) instead of the calibrated one.
const { spawn } = require('child_process');
const fs = require('fs');
const C = require('../shocker_chess/static/js/chess-core.js');
const { Engine } = require('../shocker_chess/static/js/engine.js');
const P = require('../shocker_chess/static/js/profile.js');
const Book = require('../shocker_chess/static/js/book.js');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const RATING = +arg('rating', 1500), ELO = +arg('elo', 1500), GAMES = +arg('games', 40), OFFSET = +arg('offset', 0);
const SF = arg('sf', '/usr/games/stockfish'), SFMS = +arg('sfms', 1000), OPEN = arg('openings', null);
const RAW = process.argv.includes('--raw');
const VS = arg('vs-rating', null);
const L = RAW && P.rawLadderParams ? P.rawLadderParams(RATING) : P.adaptiveParams(RATING);

class UCI {
  constructor(bin) {
    this.p = spawn(bin, [], { stdio: ['pipe', 'pipe', 'ignore'] });
    this.buf = ''; this.w = null;
    this.p.stdout.on('data', (d) => {
      this.buf += d; let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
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
  for (const [k, v] of [['Threads', 1], ['Hash', 16], ['UCI_LimitStrength', 'true'], ['UCI_Elo', ELO]]) sf.send(`setoption name ${k} value ${v}`);
  sf.send('isready'); await sf.wait(/^readyok/);
  const eng = new Engine();
  const L2 = VS ? (RAW && P.rawLadderParams ? P.rawLadderParams(+VS) : P.adaptiveParams(+VS)) : null;
  const eng2 = VS ? new Engine() : null;
  const botMove = (e, lv, moves) => {
    // same decision as app.js botMove() for an adaptive level
    const careless = lv.careless && moves.length >= 8 && Math.random() < lv.careless;
    const r = careless ? e.go({ moves, timeMs: 200, maxDepth: 1, noise: 160 })
      : e.go({ moves, timeMs: lv.timeMs, maxDepth: lv.maxDepth, noise: lv.noise });
    return r.best;
  };
  const openings = OPEN ? fs.readFileSync(OPEN, 'utf8').split('\n').filter(Boolean).map((l) => l.trim().split(/\s+/))
    : Book.LINES.map(([, l]) => l.split(' ').slice(0, 8));
  let w = 0, d = 0, l = 0;
  for (let g = 0; g < GAMES; g++) {
    const idx = g + OFFSET, botWhite = idx % 2 === 0;
    const p = new C.Position(), moves = [];
    for (const u of openings[Math.floor(idx / 2) % openings.length]) { p.make(p.uciToMove(u)); moves.push(u); }
    sf.send('ucinewgame'); eng.clearTT(); if (eng2) eng2.clearTT();
    let result = null;
    while (!result) {
      const st = p.status();
      if (st.over) { result = st.result; break; }
      if (moves.length >= 300) { result = '1/2-1/2'; break; }
      let u;
      if ((p.side === C.WHITE) === botWhite) u = botMove(eng, L, moves);
      else if (VS) u = botMove(eng2, L2, moves);
      else {
        sf.send('position startpos moves ' + moves.join(' '));
        sf.send('go movetime ' + SFMS);
        u = (await sf.wait(/^bestmove/)).split(/\s+/)[1];
      }
      p.make(p.uciToMove(u)); moves.push(u);
    }
    const s = result === '1/2-1/2' ? 0.5 : (result === '1-0') === botWhite ? 1 : 0;
    if (s === 1) w++; else if (s === 0) l++; else d++;
  }
  sf.send('quit');
  const pct = (w + d / 2) / GAMES;
  const diff = pct <= 0 ? -600 : pct >= 1 ? 600 : -400 * Math.log10(1 / pct - 1);
  console.log(JSON.stringify({ rating: RATING, raw: RAW, vsRating: VS ? +VS : null, sfElo: ELO, games: GAMES, w, d, l, score: +pct.toFixed(3), perf: Math.round(ELO + diff) }));
})();
