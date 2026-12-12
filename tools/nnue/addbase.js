#!/usr/bin/env node
// Append the classic evaluation (white's view, cp) to training lines, for residual nets.
//   SHOCKER_NET=none node tools/nnue/addbase.js in.txt > out.txt
// Output: <fen>;<cp>;<result or -1>;<classic cp>
process.env.SHOCKER_NET = 'none';
const fs = require('fs');
const readline = require('readline');
const { Engine } = require('../../shocker_chess/static/js/engine.js');
const e = new Engine();
const rl = readline.createInterface({ input: fs.createReadStream(process.argv[2]) });
const out = [];
rl.on('line', (l) => {
  const f = l.split(';');
  if (f.length < 2) return;
  try { e.pos.load(f[0]); } catch (err) { return; }
  let v = e.evaluateFull(null);
  if (e.pos.side === 1) v = -v;
  out.push(f[0] + ';' + f[1] + ';' + (f.length > 2 ? f[2] : -1) + ';' + v);
  if (out.length >= 10000) { process.stdout.write(out.join('\n') + '\n'); out.length = 0; }
});
rl.on('close', () => { if (out.length) process.stdout.write(out.join('\n') + '\n'); });
