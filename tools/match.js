#!/usr/bin/env node
// Match Shocker's engine against Stockfish (UCI).  Usage:
//   node tools/match.js --elo 1800 --ms 300 --games 56 [--sf /usr/games/stockfish] [--skill N]
//   [--sfnodes N]  Stockfish searches N nodes per move instead of --sfms milliseconds
//   [--nodes N]    Shocker searches N nodes per move instead of --ms milliseconds
//   [--openings f] one opening per line (UCI moves); default: first --plies plies of each book line
//   [--pgn f]      append every game to a PGN file
// Each opening is played with both colors.
const { spawn } = require('child_process');
const path = require('path');
const C = require('../shocker_chess/static/js/chess-core.js');
const { Engine } = require(process.env.ENGINE || '../shocker_chess/static/js/engine.js');
const Book = require('../shocker_chess/static/js/book.js');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const ELO = arg('elo', null), SKILL = arg('skill', null), MS = +arg('ms', 300), SFMS = +arg('sfms', MS);
const GAMES = +arg('games', 56), SF = arg('sf', '/usr/games/stockfish'), PLIES = +arg('plies', 8);
const OFFSET = +arg('offset', 0);
const SFNODES = arg('sfnodes', null), NODES = arg('nodes', null), PGN = arg('pgn', null);
const fs = require('fs');
const P = require('../shocker_chess/static/js/profile.js');

class UCI {
  constructor(bin) {
    this.p = spawn(bin, [], { stdio: ['pipe', 'pipe', 'ignore'] });
    this.buf = ''; this.waiters = [];
    this.p.stdout.on('data', (d) => {
      this.buf += d; let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
        for (const w of this.waiters.slice()) if (w.test(line)) { this.waiters.splice(this.waiters.indexOf(w), 1); w.resolve(line); }
      }
    });
  }
  send(s) { this.p.stdin.write(s + '\n'); }
  wait(re) { return new Promise((resolve) => this.waiters.push({ test: (l) => re.test(l), resolve })); }
  async init(opts) {
    this.send('uci'); this.name = (await Promise.all([this.wait(/^id name/), this.wait(/^uciok/)]))[0].slice(8);
    for (const [k, v] of Object.entries(opts)) this.send(`setoption name ${k} value ${v}`);
    this.send('isready'); await this.wait(/^readyok/);
  }
  async best(moves, ms) {
    this.send('position startpos' + (moves.length ? ' moves ' + moves.join(' ') : ''));
    this.send(SFNODES ? 'go nodes ' + SFNODES : 'go movetime ' + ms);
    const l = await this.wait(/^bestmove/);
    return l.split(/\s+/)[1];
  }
  quit() { this.send('quit'); }
}

async function playGame(sf, eng, opening, shockerWhite) {
  const p = new C.Position();
  const moves = [];
  for (const u of opening) { p.make(p.uciToMove(u)); moves.push(u); }
  sf.send('ucinewgame'); eng.clearTT();
  let lostStreak = 0;
  while (true) {
    const st = p.status();
    if (st.over) return { result: st.result, reason: st.reason, plies: moves.length, moves };
    if (moves.length >= 300) return { result: '1/2-1/2', reason: 'move cap', plies: moves.length, moves };
    const shockerToMove = (p.side === C.WHITE) === shockerWhite;
    let u;
    if (shockerToMove) {
      const r = eng.go(NODES ? { moves, timeMs: 1e9, nodeLimit: +NODES } : { moves, timeMs: MS });
      u = r.best;
      lostStreak = r.score < -900 ? lostStreak + 1 : 0;
      if (lostStreak >= 4) return { result: shockerWhite ? '0-1' : '1-0', reason: 'adjudicated', plies: moves.length, moves };
    } else u = await sf.best(moves, SFMS);
    const m = p.uciToMove(u);
    if (!m) throw new Error('illegal move ' + u + ' at ' + p.fen());
    p.make(m); moves.push(u);
  }
}

(async () => {
  const sf = new UCI(SF);
  const opts = { Threads: 1, Hash: 16 };
  if (ELO) Object.assign(opts, { UCI_LimitStrength: 'true', UCI_Elo: ELO });
  if (SKILL != null) opts['Skill Level'] = SKILL;
  await sf.init(opts);
  const eng = new Engine();
  const OPEN = arg('openings', null);
  const openings = OPEN ? fs.readFileSync(OPEN, 'utf8').split('\n').filter(Boolean).map((l) => l.trim().split(/\s+/))
    : Book.LINES.map(([, l]) => l.split(' ').slice(0, PLIES));
  let score = 0, w = 0, d = 0, l = 0;
  for (let g = 0; g < GAMES; g++) {
    const idx = g + OFFSET;
    const op = openings[Math.floor(idx / 2) % openings.length];
    const white = idx % 2 === 0;
    const r = await playGame(sf, eng, op, white);
    const s = r.result === '1/2-1/2' ? 0.5 : (r.result === '1-0') === white ? 1 : 0;
    score += s; if (s === 1) w++; else if (s === 0) l++; else d++;
    if (PGN) {
      const sfTag = sf.name + (SFNODES ? ` (${SFNODES} nodes/move)` : ` (${SFMS} ms/move)`) + (ELO ? ` UCI_Elo ${ELO}` : '');
      const meTag = 'Shocker' + (NODES ? ` (${NODES} nodes/move)` : ` (${MS} ms/move)`);
      let pg = P.toPgn({ date: Date.now(), userColor: white ? C.BLACK : C.WHITE, moves: r.moves, result: r.result });
      pg = pg.replace('[White "' + (white ? 'Shocker' : 'You') + '"]', '[White "' + (white ? meTag : sfTag) + '"]')
             .replace('[Black "' + (white ? 'You' : 'Shocker') + '"]', '[Black "' + (white ? sfTag : meTag) + '"]')
             .replace('[Event "Shocker Chess"]', '[Event "Shocker vs Stockfish"]')
             .replace('[Site "Local"]', `[Site "Local"]\n[Round "${idx + 1}"]\n[Termination "${r.reason}"]`);
      fs.appendFileSync(PGN, pg + '\n');
    }
    if (process.env.VERBOSE) console.log(`game ${g + 1}: ${white ? 'W' : 'B'} ${r.result} ${r.reason} ${r.plies}`);
  }
  sf.quit();
  const pct = score / GAMES;
  const diff = pct <= 0 ? -800 : pct >= 1 ? 800 : -400 * Math.log10(1 / pct - 1);
  console.log(JSON.stringify({ opponent: (sf.name || 'SF') + (ELO ? ' Elo ' + ELO : SKILL != null ? ' skill ' + SKILL : ' full') + (SFNODES ? ' nodes ' + SFNODES : ''), nodes: NODES, ms: MS, games: GAMES, w, d, l, score: pct.toFixed(3), eloDiff: Math.round(diff) }));
})();
