#!/usr/bin/env node
// Texel-style tuning of the evaluation weights against Stockfish-labeled positions.
//   node tools/tune.js --in labeled.txt [--epochs 400] [--out shocker_chess/static/js/eval-params.js]
// Minimises the squared error between sigmoid(our eval) and sigmoid(Stockfish eval).
const fs = require('fs');
const path = require('path');
const { Engine, NF } = require('../shocker_chess/static/js/engine.js');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const EPOCHS = +arg('epochs', 400), LR = +arg('lr', 1.0), OUT = arg('out', path.join(__dirname, '../shocker_chess/static/js/eval-params.js'));
const LAMBDA = +arg('l2', 0.0005);
const K = Math.log(10) / 400;
const sig = (x) => 1 / (1 + Math.exp(-K * x));

const eng = new Engine();
eng.style.botColor = -1;
const w0 = Float64Array.from([...eng.WM, ...eng.WE]);
const W = Float64Array.from(w0);
const T = new Float64Array(2 * NF);
const data = [];
let skipped = 0;
for (const line of fs.readFileSync(arg('in'), 'utf8').split('\n')) {
  if (!line) continue;
  const [fen, cpS] = line.split(';');
  const cp = +cpS;
  if (Math.abs(cp) > 2000) { skipped++; continue; }
  eng.pos.load(fen);
  T.fill(0);
  eng.evaluate(T);
  if (eng.lastNonlinear) { skipped++; continue; }
  const idx = [], val = [];
  for (let f = 0; f < NF; f++) { const d = T[f] - T[NF + f]; if (d) { idx.push(f); val.push(d); } }
  data.push({ idx: Int16Array.from(idx), val: Float32Array.from(val), ph: eng.lastPhase / 24, y: sig(cp) });
}
// deterministic shuffle + 90/10 split
let s = 12345; const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x80000000; };
for (let i = data.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [data[i], data[j]] = [data[j], data[i]]; }
const nVal = Math.floor(data.length / 10);
const val = data.slice(0, nVal), train = data.slice(nVal);
console.error(`positions: ${data.length} (skipped ${skipped}), train ${train.length}, validation ${val.length}`);

function evalPos(d) {
  let e = 0;
  for (let k = 0; k < d.idx.length; k++) { const f = d.idx[k]; e += d.val[k] * (W[f] * d.ph + W[NF + f] * (1 - d.ph)); }
  return e;
}
function loss(set) { let L = 0; for (const d of set) { const q = sig(evalPos(d)) - d.y; L += q * q; } return L / set.length; }

const m = new Float64Array(2 * NF), v = new Float64Array(2 * NF), g = new Float64Array(2 * NF);
const b1 = 0.9, b2 = 0.999;
// the king has no material weight; keep material entries for the king untouched
const frozen = new Uint8Array(2 * NF);
console.error(`start: train ${loss(train).toExponential(4)}  val ${loss(val).toExponential(4)}`);
let best = Infinity, bestW = Float64Array.from(W), bad = 0;
for (let ep = 1; ep <= EPOCHS; ep++) {
  g.fill(0);
  for (const d of train) {
    const e = evalPos(d);
    const p = sig(e);
    const dl = 2 * (p - d.y) * p * (1 - p) * K;
    for (let k = 0; k < d.idx.length; k++) {
      const f = d.idx[k];
      g[f] += dl * d.val[k] * d.ph;
      g[NF + f] += dl * d.val[k] * (1 - d.ph);
    }
  }
  const n = train.length;
  for (let i = 0; i < 2 * NF; i++) {
    if (frozen[i]) continue;
    const gi = g[i] / n * 1e6 + LAMBDA * (W[i] - w0[i]); // scale gradients to a comfortable range
    m[i] = b1 * m[i] + (1 - b1) * gi;
    v[i] = b2 * v[i] + (1 - b2) * gi * gi;
    const mh = m[i] / (1 - Math.pow(b1, ep)), vh = v[i] / (1 - Math.pow(b2, ep));
    W[i] -= LR * mh / (Math.sqrt(vh) + 1e-8);
  }
  if (ep % 10 === 0 || ep === EPOCHS) {
    const lv = loss(val);
    if (lv < best - 1e-7) { best = lv; bestW.set(W); bad = 0; } else if (++bad >= 5) { console.error(`early stop at epoch ${ep}`); break; }
    if (ep % 50 === 0) console.error(`epoch ${ep}: train ${loss(train).toExponential(4)}  val ${lv.toExponential(4)}`);
  }
}
console.error(`best validation loss ${best.toExponential(4)}`);
const mg = Array.from(bestW.slice(0, NF), (x) => Math.round(x));
const eg = Array.from(bestW.slice(NF), (x) => Math.round(x));
const src = `/* Shocker Chess - evaluation weights tuned against Stockfish evaluations (tools/tune.js).
 * ${data.length} positions, validation MSE ${best.toExponential(4)}. Generated ${new Date().toISOString().slice(0, 10)}. */
(function (root) {
  const P = { mg: ${JSON.stringify(mg)}, eg: ${JSON.stringify(eg)} };
  if (typeof module !== 'undefined' && module.exports) module.exports = P;
  else root.SHOCKER_PARAMS = P;
})(typeof self !== 'undefined' ? self : this);
`;
fs.writeFileSync(OUT, src);
console.error('wrote ' + OUT);
