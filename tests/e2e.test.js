// End-to-end: launches the real server, plays a game in Chromium by clicking, checks coaching & learning.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'); const os = require('os'); const path = require('path');

const SHOTS = process.env.SHOTS || path.join(__dirname, '..', 'screenshots');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shocker-e2e-'));
const port = 8800 + Math.floor(Math.random() * 100);
const srv = spawn('python3', ['-m', 'shocker_chess', '--no-browser', '--port', String(port), '--data-dir', dataDir], { cwd: path.join(__dirname, '..'), stdio: 'inherit' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; };

(async () => {
  await sleep(1200);
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://localhost:${port}/`);
  await page.waitForFunction(() => window.shocker && window.shocker.game);
  // a fresh profile opens on Learn with the beginner buddy
  check(await page.isVisible('#tab-learn'), 'fresh profile opens the Learn tab');
  check((await page.evaluate(() => window.shocker.game.level)) === 'buddy50', 'fresh profile plays the beginner buddy');
  await page.click('[data-lesson="pawn"]');
  await page.click('.sq[data-sq="e2"]'); await page.click('.sq[data-sq="e4"]');
  await page.waitForFunction(() => document.querySelector('#lesFeedback .ok'));
  check(await page.isEnabled('#lesNext'), 'lesson exercise accepted and Next enabled');
  check(await page.isVisible('#lessonBanner'), 'lesson task shown above the board');
  await page.click('#lesNext');
  check((await page.textContent('.lesson .muted.small')).includes('step 2 of 3'), 'Next goes to the next step');
  await page.click('.sq[data-sq="d4"]'); await page.click('.sq[data-sq="e5"]');
  await page.waitForFunction(() => document.querySelector('#lesFeedback .ok'));
  await page.click('#banNext'); // the Next button above the board
  check((await page.textContent('.lesson .muted.small')).includes('step 3 of 3'), 'Next above the board works');
  await page.click('.sq[data-sq="b7"]'); await page.click('.sq[data-sq="b8"]');
  await page.click('button[title="Queen"]');
  await page.waitForFunction(() => document.querySelector('#lesFeedback .ok'));
  await page.click('#lesNext');
  check((await page.textContent('.lesson h3')) === 'The rook', 'Next lesson opens the next lesson');
  check(await page.evaluate(() => !!window.shocker.profile.learn.done.pawn), 'finished lesson is marked done');
  await page.click('#lesBack');
  await page.click('[data-buddy="buddy50"]');
  await page.waitForFunction(() => window.shocker.game.level === 'buddy50' && window.shocker.game.userColor === 0);
  await page.click('.sq[data-sq="g1"]'); await page.click('.sq[data-sq="f3"]');
  await page.waitForFunction(() => window.shocker.game.moves.length >= 2 && document.querySelector('#coachFeed .coach-msg.beginner'), null, { timeout: 20000 });
  check(/knight out/.test(await page.textContent('#coachFeed')), 'beginner coach explains the move in plain words');
  // make the test fast: choose white, strong level
  await page.evaluate(() => { const s = window.shocker.profile.settings; s.color = 'white'; s.level = 'adaptive'; });
  await page.click('#btnNew');
  await page.click('#ngColor button[data-v="white"]');
  await page.selectOption('#ngLevel', 'adaptive');
  await page.click('#ngStart');
  await page.waitForFunction(() => window.shocker.game && window.shocker.game.level === 'adaptive' && window.shocker.game.userColor === 0 && window.shocker.game.moves.length === 0);
  check((await page.textContent('#botSub')).includes('1500'), 'adaptive bot starts at ≈1500');

  const clickMove = async (from, to) => {
    await page.click(`.sq[data-sq="${from}"]`);
    await page.click(`.sq[data-sq="${to}"]`);
  };
  const waitUserTurn = (n) => page.waitForFunction((n) => window.shocker.game.moves.length >= n && (window.shocker.game.over || window.shocker.pos.side === 0), n, { timeout: 30000 });

  // a deliberately bad game: hang the queen early
  const plan = [['e2', 'e4'], ['d1', 'h5'], ['h5', 'h7'], ['g1', 'f3'], ['f1', 'c4']];
  let ply = 0;
  for (const [f, t] of plan) {
    const g = await page.evaluate(() => ({ over: window.shocker.game.over }));
    if (g.over) break;
    const legal = await page.evaluate(([f, t]) => !!window.shocker.pos.uciToMove(f + t), [f, t]);
    if (!legal) { console.log('skip illegal', f + t); continue; }
    await clickMove(f, t);
    ply += 2;
    await waitUserTurn(ply);
  }
  // drag-and-drop test for one move
  const legalDrag = await page.evaluate(() => !!window.shocker.pos.uciToMove('b1c3'));
  if (legalDrag) {
    const a = await page.locator('.sq[data-sq="b1"]').boundingBox(), b = await page.locator('.sq[data-sq="c3"]').boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 }); await page.mouse.up();
    ply += 2; await waitUserTurn(ply);
    check(await page.evaluate(() => window.shocker.game.moves.includes('b1c3')), 'drag and drop move works');
  }
  await page.waitForFunction(() => Object.keys(window.shocker.game.analysis).length >= 3, null, { timeout: 30000 });
  const feed = await page.textContent('#coachFeed');
  check(/Blunder|Mistake|Inaccuracy/.test(feed), 'coach flags the queen blunder: ' + feed.slice(0, 160).replace(/\s+/g, ' '));
  await page.screenshot({ path: path.join(SHOTS, '1-play-coach.png') });

  // hint
  await page.click('#btnHint');
  await page.waitForFunction(() => document.querySelectorAll('.arrows line').length > 0, null, { timeout: 10000 });
  check(true, 'hint arrow shown');

  // resign
  await page.click('#btnResign');
  await page.click('#askYes'); // in-page confirmation
  await page.waitForSelector('#sumReview', { timeout: 30000 });
  await page.screenshot({ path: path.join(SHOTS, '2-summary.png') });
  const sum = await page.textContent('#modalCard');
  check(/Bot level/.test(sum) && /1500 → ≈1/.test(sum), 'summary shows adaptive level change: ' + (sum.match(/≈1500 → ≈\d+/) || [''])[0]);
  const prof = JSON.parse(fs.readFileSync(path.join(dataDir, 'profile.json'), 'utf8'));
  check(prof.games.length === 1, 'game saved to profile.json on disk');
  const userPlies = prof.games[0].moves.filter((_, i) => i % 2 === 0).length;
  check(prof.games[0].analysis.length === userPlies, `every user move analysed (${prof.games[0].analysis.length}/${userPlies})`);
  check(Object.keys(prof.userMoves).length >= 4, 'user move tree learned (' + Object.keys(prof.userMoves).length + ' positions)');
  check(prof.drills.length >= 1, 'mistakes became drills (' + prof.drills.length + ')');
  check(prof.adaptive.history.length === 1 && prof.adaptive.botRating < 1500, 'adaptive level eased after a blunder-filled loss (now ' + prof.adaptive.botRating + ')');

  await page.click('#sumReview');
  await page.waitForSelector('#reviewMoves .rm');
  check((await page.textContent('#reviewExplain')).length > 20, 'review explains the first mistake');
  await page.screenshot({ path: path.join(SHOTS, '3-review.png') });

  await page.click('.tabs button[data-tab="habits"]');
  await page.waitForSelector('#chPhase svg');
  check(await page.locator('#chRating svg').count() === 1, 'adaptive level chart shown');
  check((await page.textContent('#habitsContent')).includes('How Shocker is adapting'), 'habits page renders');
  await page.screenshot({ path: path.join(SHOTS, '4-habits.png'), fullPage: true });

  await page.click('.tabs button[data-tab="drills"]');
  await page.waitForSelector('.drill-card');
  const drill = await page.evaluate(() => window.shocker.drill && window.shocker.drill.d);
  await clickMove(drill.best.slice(0, 2), drill.best.slice(2, 4));
  await page.waitForSelector('#drillFeedback .ok', { timeout: 10000 });
  check(true, 'drill solved with the best move');
  await page.screenshot({ path: path.join(SHOTS, '5-drill.png') });

  // reload: profile persists and habit alert shows when repeating the position
  await page.reload();
  await page.waitForFunction(() => window.shocker && window.shocker.profile.games.length === 1);
  check(true, 'profile persisted across reload');

  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  srv.kill();
  console.log(failures ? `${failures} FAILURE(S)` : 'E2E ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); srv.kill(); process.exit(1); });
