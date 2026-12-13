#!/usr/bin/env node
// Assemble tools/nnue/simd.wat and embed it (base64) into engine.js between the NN_WASM markers.
//   npm install wabt   (once, anywhere on NODE_PATH)
//   node tools/nnue/build-wasm.js
const fs = require('fs');
const path = require('path');
const engine = path.join(__dirname, '../../shocker_chess/static/js/engine.js');
require('wabt')().then((wabt) => {
  const src = fs.readFileSync(path.join(__dirname, 'simd.wat'), 'utf8');
  const mod = wabt.parseWat('simd.wat', src, { simd: true });
  const { buffer } = mod.toBinary({});
  const b64 = Buffer.from(buffer).toString('base64');
  let js = fs.readFileSync(engine, 'utf8');
  const re = /(\/\* NN_WASM \*\/ ')[^']*(')/;
  if (!re.test(js)) throw new Error('NN_WASM marker not found in engine.js');
  js = js.replace(re, `$1${b64}$2`);
  fs.writeFileSync(engine, js);
  console.log(`embedded ${buffer.length} bytes of WebAssembly into engine.js`);
});
