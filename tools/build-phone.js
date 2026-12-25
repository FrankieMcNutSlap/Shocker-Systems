#!/usr/bin/env node
// Builds the phone version: the same app as shocker_chess/static, but saving to the viewer's Claude account
// (packaging/phone/storage.js) instead of the local server. It runs as a hosted Claude page.
//   node tools/build-phone.js <out-dir>
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const out = path.resolve(process.argv[2] || path.join(root, 'build', 'phone'));
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'shocker_chess', 'static'), out, { recursive: true });
fs.copyFileSync(path.join(root, 'packaging', 'phone', 'storage.js'), path.join(out, 'js', 'storage.js'));
const idx = path.join(out, 'index.html');
let html = fs.readFileSync(idx, 'utf8');
const meta = '<meta name="claude:search" content="A chess app where you play an engine that learns your habits, adapts its strength to your level and coaches your mistakes. Beginners get short lessons on how the pieces move and a gentle practice bot with a coach that explains every move. Tap pieces to move on a full board and review games move by move. Similar to a chess trainer or chess coach app.">';
html = html.replace('<title>Shocker Chess</title>', '<title>Shocker Chess</title>\n' + meta);
html = html.replace('content="width=device-width, initial-scale=1"', 'content="width=device-width, initial-scale=1, viewport-fit=cover"');
html = html.replace('>Export profile<', '>Copy profile<').replace('>Download all games (PGN)<', '>Copy all games (PGN)<');
fs.writeFileSync(idx, html);
// iPhone notch / home bar: keep content inside the safe area (needed with viewport-fit=cover)
fs.appendFileSync(path.join(out, 'css', 'style.css'), '\nbody { padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }\n');
console.log('phone build written to ' + out);
