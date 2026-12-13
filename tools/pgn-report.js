#!/usr/bin/env node
// Summarise match PGNs written by tools/match.js --pgn: Shocker's wins/draws/losses,
// result by color and by termination, and a merged PGN with renumbered rounds.
//   node tools/pgn-report.js --out merged.pgn a.pgn b.pgn ...
const fs = require('fs');
const args = process.argv.slice(2);
let out = null;
const files = [];
for (let i = 0; i < args.length; i++) { if (args[i] === '--out') out = args[++i]; else files.push(args[i]); }
const games = [];
for (const f of files) {
  const txt = fs.readFileSync(f, 'utf8');
  for (const g of txt.split(/\n(?=\[Event )/)) if (g.trim()) games.push(g.trim());
}
const tag = (g, k) => { const m = g.match(new RegExp('\\[' + k + ' "([^"]*)"\\]')); return m ? m[1] : ''; };
games.sort((a, b) => +tag(a, 'Round') - +tag(b, 'Round'));
const s = { w: 0, d: 0, l: 0, white: { w: 0, d: 0, l: 0 }, black: { w: 0, d: 0, l: 0 }, term: {} };
const seen = new Set();
let dup = 0;
for (const g of games) {
  const moves = g.slice(g.indexOf('\n\n') + 2).replace(/\s+/g, ' ');
  if (seen.has(moves)) dup++;
  seen.add(moves);
  const white = tag(g, 'White').startsWith('Shocker');
  const r = tag(g, 'Result');
  const k = r === '1/2-1/2' ? 'd' : (r === '1-0') === white ? 'w' : 'l';
  s[k]++; s[white ? 'white' : 'black'][k]++;
  const t = (k === 'w' ? 'win: ' : k === 'l' ? 'loss: ' : 'draw: ') + tag(g, 'Termination');
  s.term[t] = (s.term[t] || 0) + 1;
}
const n = s.w + s.d + s.l;
console.log(JSON.stringify({ games: n, wins: s.w, draws: s.d, losses: s.l, score: ((s.w + s.d / 2) / n).toFixed(3),
  asWhite: s.white, asBlack: s.black, terminations: s.term, duplicateGames: dup }, null, 1));
if (out) fs.writeFileSync(out, games.join('\n\n') + '\n');
