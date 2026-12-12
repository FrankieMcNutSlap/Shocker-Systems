/* Shocker Chess - application controller. */
(function () {
  'use strict';
  const C = ChessCore, P = ShockerProfile, Coach = ShockerCoach, Book = ShockerBook, Charts = ShockerCharts;
  const esc = Charts.esc;
  const $ = (id) => document.getElementById(id);

  const LEVELS = {
    adaptive: { label: 'Adaptive (starts ≈1500, gets stronger as you improve)', adaptive: true },
    novice: { label: '1 · Novice', maxDepth: 1, noise: 200, timeMs: 300, model: false },
    casual: { label: '2 · Casual', maxDepth: 2, noise: 90, timeMs: 500, model: true },
    club: { label: '3 · Club', maxDepth: 4, noise: 35, timeMs: 800, model: true },
    strong: { label: '4 · Strong', maxDepth: 64, noise: 0, timeMs: 1200, model: true },
    master: { label: '5 · Master', maxDepth: 64, noise: 0, timeMs: 2500, model: true, style: true },
    shutdown: { label: '6 · Shutdown (max strength + exploits your habits)', maxDepth: 64, noise: 0, timeMs: 3500, model: true, style: true, fullExploit: true },
  };
  const COACH_TIME = 700;

  // ------------------------------------------------------------------ engine client
  class EngineClient {
    constructor() { this.spawn(); }
    spawn() {
      this.w = new Worker('js/engine.js');
      this.pending = new Map();
      this.seq = 0;
      this.w.onmessage = (ev) => {
        const msg = ev.data, pend = this.pending.get(msg.id);
        if (!pend) return;
        if (msg.type === 'info') { if (pend.onInfo) pend.onInfo(msg.info); return; }
        this.pending.delete(msg.id);
        if (msg.type === 'error') pend.reject(new Error(msg.error)); else pend.resolve(msg.result);
      };
      if (this.cfg) this.config(this.cfg);
    }
    send(msg, onInfo) {
      const id = ++this.seq;
      return new Promise((resolve, reject) => {
        this.pending.set(id, { resolve, reject, onInfo });
        this.w.postMessage(Object.assign({ id }, msg));
      });
    }
    config(cfg) { this.cfg = cfg; return this.send(Object.assign({ type: 'config' }, cfg)); }
    go(opts, onInfo) { return this.send(Object.assign({ type: 'go', info: !!onInfo }, opts), onInfo); }
    cancel() {
      this.w.terminate();
      for (const p of this.pending.values()) p.reject(new Error('cancelled'));
      this.spawn();
    }
  }

  // ------------------------------------------------------------------ state
  const app = {
    profile: null, stats: null, adapt: null,
    bot: null, coach: null, board: null,
    game: null, pos: null, token: 0,
    viewPly: null, // null = live
    tab: 'play',
    review: null, // {game, fens, ply}
    drill: null,
    hintsUsed: 0,
  };

  /** Engine settings for the current game (fixed at game start for the adaptive level). */
  function lvl() {
    const key = app.game ? app.game.level : app.profile.settings.level;
    if (key === 'adaptive' || !LEVELS[key]) {
      const rating = app.game && app.game.botRating ? app.game.botRating : app.profile.adaptive.botRating;
      return Object.assign({ label: 'Adaptive', adaptive: true }, P.adaptiveParams(rating));
    }
    return LEVELS[key];
  }
  function levelText() {
    const L = lvl();
    return L.adaptive ? `Adaptive · ≈${L.rating}` : 'Level: ' + L.label.replace(/^\d · /, '');
  }
  function save(immediate) { return ShockerStorage.save(app.profile, immediate); }

  function refreshKnowledge() {
    app.stats = P.computeStats(app.profile);
    app.adapt = P.deriveStyle(app.profile, app.stats);
    const due = app.profile.drills.filter((d) => d.due <= Date.now()).length;
    $('drillBadge').textContent = due;
    $('drillBadge').classList.toggle('hidden', !due);
  }

  async function configureBot(userColor) {
    const L = lvl();
    const st = app.adapt.style;
    const style = L.style ? { botColor: userColor ^ 1, tradeBias: st.tradeBias, kingAttack: st.kingAttack, contempt: st.contempt }
      : { botColor: userColor ^ 1, tradeBias: 0, kingAttack: 0, contempt: 0 };
    const model = L.model ? P.engineModel(app.profile, userColor) : [];
    const exploitCap = L.adaptive ? Math.min(st.exploitCap, L.exploitCap) : L.fullExploit ? st.exploitCap : Math.min(st.exploitCap, 90);
    await app.bot.config({ style, userColor, model, exploitCap });
  }

  // ------------------------------------------------------------------ game flow
  function newGameDialog() {
    const s = app.profile.settings;
    const card = $('modalCard');
    card.innerHTML = `<h2>New game</h2>
      <div class="box-title">Play as</div>
      <div class="choice-row" id="ngColor">
        <button data-v="white">♔ White</button><button data-v="random">Random</button><button data-v="black">♚ Black</button>
      </div>
      <div class="box-title">Bot strength</div>
      <select id="ngLevel" style="width:100%">${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}" ${k === s.level ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>
      <p class="muted small">At every level the bot remembers your games. "Shutdown" plays at full strength and uses everything it knows about you.</p>
      <div class="row" style="justify-content:flex-end;margin-top:16px"><button id="ngCancel">Cancel</button><button id="ngStart" class="primary">Start</button></div>`;
    let color = s.color;
    const setOn = () => card.querySelectorAll('#ngColor button').forEach((b) => b.classList.toggle('on', b.dataset.v === color));
    card.querySelectorAll('#ngColor button').forEach((b) => b.onclick = () => { color = b.dataset.v; setOn(); });
    setOn();
    $('ngCancel').onclick = closeModal;
    $('ngStart').onclick = () => {
      s.color = color; s.level = $('ngLevel').value; save();
      syncSettingsForm();
      closeModal();
      startGame();
    };
    openModal();
  }

  async function startGame() {
    app.token++;
    app.bot.cancel();
    app.coach.cancel();
    const s = app.profile.settings;
    const userColor = s.color === 'white' ? C.WHITE : s.color === 'black' ? C.BLACK : (Math.random() < 0.5 ? C.WHITE : C.BLACK);
    app.pos = new C.Position();
    app.game = {
      id: Date.now().toString(36), date: Date.now(), startFen: C.START_FEN, userColor,
      moves: [], sans: [], fens: [C.START_FEN], analysis: {}, over: false, result: null, reason: null,
      level: LEVELS[s.level] ? s.level : 'adaptive', botRating: app.profile.adaptive.botRating, takebacks: 0, hints: 0, evals: {},
    };
    app.coachChain = Promise.resolve();
    app.viewPly = null;
    $('coachFeed').innerHTML = '<div class="muted">Make a move - I\'ll comment on each one.</div>';
    $('habitAlert').classList.add('hidden');
    app.board.setOrientation(userColor);
    app.board.setArrows([]);
    app.board.setMarks({});
    $('botSub').textContent = levelText();
    $('userSub').textContent = userColor === C.WHITE ? 'White' : 'Black';
    // Config messages are posted right away and the workers handle messages in order,
    // so the user can move while the (fresh) workers are still starting up.
    const g = app.game;
    const ready = Promise.all([
      configureBot(userColor),
      app.coach.config({ style: { botColor: -1, tradeBias: 0, kingAttack: 0, contempt: 0 }, userColor: -1, model: [] }),
    ]).catch(() => {});
    showTab('play');
    updateAll();
    if (userColor === C.BLACK) { await ready; if (app.game === g) botMove(); } else userTurn();
  }

  function setStatus(text) { $('gameStatus').textContent = text; }

  function userTurn() {
    const g = app.game;
    if (!g || g.over) return;
    setStatus('Your move.');
    if (app.tab === 'review' || app.tab === 'drills') return;
    app.board.setInteractive(app.viewPly == null, g.userColor);
    // habit alert
    $('habitAlert').classList.add('hidden');
    if (app.profile.settings.habitAlerts) {
      const al = P.habitAlert(app.profile, app.pos.key());
      if (al) {
        const m = app.pos.uciToMove(al.uci);
        if (m) {
          const san = app.pos.moveToSan(m);
          $('habitAlert').innerHTML = `<b>⚠ Habit alert:</b> you've been in this exact position ${al.total} time${al.total > 1 ? 's' : ''} before. You played <b>${esc(san)}</b> ${al.times}× and it cost you about ${(al.avgLoss / 100).toFixed(1)} pawns on average. The bot knows this - find something better.`;
          $('habitAlert').classList.remove('hidden');
        }
      }
    }
  }

  function onBoardMove(uci) {
    if (app.drill && app.tab === 'drills') return drillMove(uci);
    const g = app.game;
    if (!g || g.over || app.pos.side !== g.userColor || app.viewPly != null) return;
    $('habitAlert').classList.add('hidden');
    app.board.setArrows([]);
    applyMove(uci, true);
  }

  function applyMove(uci, byUser) {
    const g = app.game;
    const m = app.pos.uciToMove(uci);
    if (!m) { console.warn('illegal', uci); return; }
    const san = app.pos.moveToSan(m);
    app.pos.make(m);
    g.moves.push(uci); g.sans.push(san); g.fens.push(app.pos.fen());
    const ply = g.moves.length - 1;
    if (byUser) queueAnalysis(ply);
    updateAll();
    const st = app.pos.status();
    if (st.over) return endGame(st.result, st.reason);
    if (app.pos.side === g.userColor) userTurn(); else botMove();
  }

  async function botMove() {
    const g = app.game, token = app.token;
    app.board.setInteractive(false);
    setStatus('Shocker is thinking…');
    $('thinking').classList.remove('hidden');
    const L = lvl();
    const t0 = Date.now();
    let uci = null;
    try {
      // opening book (skipped when the bot sees a chance to steer you into a known mistake)
      if (L.noise < 100) uci = P.botOpeningMove(app.profile, app.pos, g.moves.length, L.model);
      if (!uci) {
        // lower adaptive ratings occasionally play a careless, human-like move
        const careless = L.careless && g.moves.length >= 8 && Math.random() < L.careless;
        const res = careless
          ? await app.bot.go({ fen: g.startFen, moves: g.moves, timeMs: 200, maxDepth: 1, noise: 160, useModel: false })
          : await app.bot.go({ fen: g.startFen, moves: g.moves, timeMs: L.timeMs, maxDepth: L.maxDepth, noise: L.noise, useModel: L.model });
        uci = res.best;
      }
    } catch (e) {
      if (token !== app.token) return;
      console.error(e);
    }
    if (token !== app.token || !uci) return;
    const wait = Math.max(0, 350 - (Date.now() - t0));
    setTimeout(() => {
      if (token !== app.token) return;
      $('thinking').classList.add('hidden');
      applyMove(uci, false);
    }, wait);
  }

  // ------------------------------------------------------------------ coaching
  function evalPosition(n) {
    const g = app.game;
    if (g.evals[n]) return g.evals[n];
    const p = C.replay(g.startFen, g.moves.slice(0, n));
    if (p.legalMoves().length === 0) {
      const r = { best: null, score: p.inCheck() ? -30000 : 0, mate: p.inCheck() ? 0 : null, pv: [] };
      g.evals[n] = Promise.resolve(r);
      return g.evals[n];
    }
    g.evals[n] = app.coach.go({ fen: g.startFen, moves: g.moves.slice(0, n), timeMs: COACH_TIME, maxDepth: 18 });
    return g.evals[n];
  }

  function queueAnalysis(ply) {
    const g = app.game;
    app.coachChain = app.coachChain.then(async () => {
      if (app.game !== g || g.moves.length <= ply || g.analysis[ply]) return;
      const moves = g.moves.slice(0, ply + 1);
      let before, after;
      try { before = await evalPosition(ply); after = await evalPosition(ply + 1); } catch (e) { return; }
      if (app.game !== g || g.moves.length <= ply || g.moves[ply] !== moves[ply]) return;
      const history = [];
      for (let i = ply - 2; i >= 0; i -= 2) history.push(g.moves[i].slice(2, 4));
      const a = Coach.analyzeMove({ fenBefore: g.fens[ply], uci: g.moves[ply], before, after, ply, history });
      g.analysis[ply] = a;
      if (app.profile.settings.liveCoach || g.over) addCoachMessage(a);
      updateMoveList();
      updateEvalBar(-Coach.scoreCp(after) * (g.userColor === C.WHITE ? 1 : -1), after);
    }).catch((e) => console.warn(e));
  }

  function addCoachMessage(a) {
    const feed = $('coachFeed');
    if (feed.querySelector('.muted')) feed.innerHTML = '';
    const ci = Coach.CLASS_INFO[a.cls];
    const moveNo = Math.floor(a.ply / 2) + 1 + (a.ply % 2 ? '…' : '.');
    const div = document.createElement('div');
    div.className = 'coach-msg ' + ci.css;
    const quiet = a.cls === 'good' || a.cls === 'excellent';
    div.innerHTML = `<span class="cls ${ci.css}">${ci.icon} ${ci.label}</span> <b>${moveNo} ${esc(a.san)}</b> ` +
      (quiet ? '' : esc(a.text.replace(/^[^.!]*[.!]\s*/, ''))) +
      (a.tip && ['mistake', 'blunder'].includes(a.cls) ? `<span class="tip">💡 ${esc(a.tip)}</span>` : '');
    div.title = 'Click to see this position';
    div.onclick = () => showPly(a.ply, a);
    feed.prepend(div);
    while (feed.children.length > 40) feed.lastChild.remove();
  }

  function arrowsFor(a) {
    const arr = [];
    if (a.best && a.best !== a.uci) arr.push({ from: a.best.slice(0, 2), to: a.best.slice(2, 4), color: '#0aac23', title: 'Best: ' + a.bestSan });
    const bad = ['inaccuracy', 'mistake', 'blunder'].includes(a.cls);
    arr.push({ from: a.uci.slice(0, 2), to: a.uci.slice(2, 4), color: bad ? '#dc3c3d' : '#338ced', title: 'Played: ' + a.san });
    return arr;
  }

  function updateEvalBar(cpWhite, res) {
    const bar = $('evalbar');
    const on = app.profile.settings.showEval || (app.game && app.game.over);
    bar.classList.toggle('hidden', !on);
    if (!on) return;
    const wp = Coach.winPct(cpWhite);
    $('evalFill').style.height = wp + '%';
    const mate = res && res.mate;
    $('evalText').textContent = mate != null ? 'M' + Math.abs(mate) : (Math.abs(cpWhite) / 100).toFixed(1);
  }

  async function hint() {
    const g = app.game;
    if (!g || g.over || app.pos.side !== g.userColor) return;
    g.hints++;
    $('btnHint').disabled = true;
    try {
      const r = await evalPosition(g.moves.length);
      if (app.game !== g) return;
      if (r.best) app.board.setArrows([{ from: r.best.slice(0, 2), to: r.best.slice(2, 4), color: '#338ced', title: 'Hint' }]);
    } finally { $('btnHint').disabled = false; }
  }

  function takeback() {
    const g = app.game;
    if (!g || g.over || !g.moves.length) return;
    app.token++;
    app.bot.cancel();
    $('thinking').classList.add('hidden');
    // remove back to the last position where it's the user's turn (at least one user move)
    let n = g.moves.length;
    do { n--; } while (n > 0 && (n % 2 === 0 ? C.WHITE : C.BLACK) !== g.userColor);
    if ((n % 2 === 0 ? C.WHITE : C.BLACK) !== g.userColor) return;
    g.moves.length = n; g.sans.length = n; g.fens.length = n + 1;
    for (const k of Object.keys(g.analysis)) if (+k >= n) delete g.analysis[k];
    for (const k of Object.keys(g.evals)) if (+k > n) delete g.evals[k];
    g.takebacks++;
    app.pos = C.replay(g.startFen, g.moves);
    app.coach.cancel();
    app.coachChain = Promise.resolve();
    for (const k of Object.keys(g.evals)) delete g.evals[k];
    for (let i = 0; i < n; i++) if (!g.analysis[i] && ((i % 2 === 0 ? C.WHITE : C.BLACK) === g.userColor)) queueAnalysis(i);
    app.viewPly = null;
    app.board.setArrows([]);
    updateAll();
    userTurn();
  }

  function resign() {
    const g = app.game;
    if (!g || g.over) return;
    if (!confirm('Resign this game?')) return;
    endGame(g.userColor === C.WHITE ? '0-1' : '1-0', 'resignation');
  }

  async function endGame(result, reason) {
    const g = app.game;
    if (g.over) return;
    g.over = true; g.result = result; g.reason = reason;
    app.token++;
    app.bot.cancel();
    $('thinking').classList.add('hidden');
    app.board.setInteractive(false);
    const sc = result === '1/2-1/2' ? 0.5 : ((result === '1-0') === (g.userColor === C.WHITE) ? 1 : 0);
    const label = sc === 1 ? 'You won' : sc === 0 ? 'Shocker won' : 'Draw';
    setStatus(`${label} (${result}) by ${reason}. Analysing your game…`);
    await app.coachChain;
    const analysis = Object.values(g.analysis).sort((a, b) => a.ply - b.ply);
    const accuracy = analysis.length ? Math.round(analysis.reduce((s, a) => s + a.accuracy, 0) / analysis.length * 10) / 10 : null;
    const record = {
      id: g.id, date: g.date, startFen: g.startFen, userColor: g.userColor, result, reason,
      moves: g.moves.slice(), analysis: analysis.map(slimAnalysis), accuracy,
      opening: Book.openingName(g.moves), level: g.level, botRating: g.level === 'adaptive' ? g.botRating : null, takebacks: g.takebacks, hints: g.hints,
    };
    g.record = record;
    const userMoves = analysis.length;
    if (userMoves >= 2) {
      P.learnFromGame(app.profile, record);
      if (record.level === 'adaptive') record.ratingChange = P.updateAdaptive(app.profile, record);
      await save(true);
      refreshKnowledge();
    }
    setStatus(`${label} (${result}) by ${reason}.`);
    updateAll();
    showSummary(record, label, userMoves >= 2);
  }

  function slimAnalysis(a) {
    return {
      ply: a.ply, uci: a.uci, san: a.san, fenBefore: a.fenBefore, best: a.best, bestSan: a.bestSan,
      pv: (a.pv || []).slice(0, 8), threatPv: (a.threatPv || []).slice(0, 6), cpBefore: a.cpBefore, cpAfter: a.cpAfter,
      loss: a.loss, accuracy: a.accuracy, cls: a.cls, themes: a.themes, phase: a.phase, text: a.text, tip: a.tip, piece: a.piece,
    };
  }

  function classCounts(analysis) {
    const c = { best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
    for (const a of analysis) c[a.cls]++;
    return c;
  }

  function ratingChangeHtml(rc) {
    const d = rc.delta;
    const arrow = d > 0 ? '▲' : d < 0 ? '▼' : '■';
    const msg = d > 0 ? 'Nice game - Shocker levels up to keep pushing you.' : d < 0 ? 'Shocker eases off a little for the next game.' : 'Shocker stays at this level.';
    return `<div class="rating-change"><div><span class="muted small">Bot level</span><br><b>≈${rc.before} → ≈${rc.after}</b> <span class="delta ${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${arrow} ${d > 0 ? '+' : ''}${d}</span></div>
      <div><span class="muted small">Your estimated rating</span><br><b>≈${rc.userAfter}</b> <span class="muted small">(${rc.userAfter - rc.userBefore >= 0 ? '+' : ''}${rc.userAfter - rc.userBefore})</span></div></div>
      <p class="small muted">${esc(msg)} (${esc(rc.why)})</p>`;
  }

  function showSummary(record, label, learned) {
    const c = classCounts(record.analysis);
    const themes = {};
    for (const a of record.analysis) for (const t of a.themes || []) if (t !== 'passive') themes[t] = (themes[t] || 0) + 1;
    const top = Object.entries(themes).sort((a, b) => b[1] - a[1]).slice(0, 3);
    $('modalCard').innerHTML = `<h2>${esc(label)}</h2>
      <p class="muted">${esc(record.result)} · ${esc(record.reason)} · ${esc(record.opening)}</p>
      ${record.ratingChange ? ratingChangeHtml(record.ratingChange) : ''}
      <div class="review-summary">
        <div class="tile"><div class="v">${record.accuracy != null ? record.accuracy.toFixed(1) + '%' : '-'}</div><div class="l">Your accuracy</div></div>
        <div class="tile"><div class="v">${c.mistake}</div><div class="l"><span class="cls c-mistake">? Mistakes</span></div></div>
        <div class="tile"><div class="v">${c.blunder}</div><div class="l"><span class="cls c-blunder">?? Blunders</span></div></div>
      </div>
      ${top.length ? `<div class="box-title">What went wrong</div>${top.map(([t, n]) => `<div class="focus"><b>${esc(Coach.THEMES[t].label)} ×${n}</b>${esc(Coach.THEMES[t].tip)}</div>`).join('')}` : '<p>Clean game - no recurring problems found.</p>'}
      <p class="muted small">${learned ? 'Shocker has learned from this game. Your mistakes were added to your drill queue.' : 'Game too short to learn from.'}</p>
      <div class="row" style="justify-content:flex-end"><button id="sumClose">Close</button><button id="sumReview" class="primary">Review mistakes</button><button id="sumNew">New game</button></div>`;
    openModal();
    $('sumClose').onclick = closeModal;
    $('sumNew').onclick = () => { closeModal(); newGameDialog(); };
    $('sumReview').onclick = () => { closeModal(); openReview(record); };
  }

  // ------------------------------------------------------------------ rendering
  function updateAll() {
    const g = app.game;
    const showFen = app.viewPly == null ? null : g.fens[app.viewPly];
    const pos = showFen ? new C.Position(showFen) : app.pos;
    const plyShown = app.viewPly == null ? g.moves.length : app.viewPly;
    const last = plyShown > 0 ? [g.moves[plyShown - 1].slice(0, 2), g.moves[plyShown - 1].slice(2, 4)] : null;
    if (app.tab !== 'drills' && app.tab !== 'review') app.board.setPosition(pos, last);
    $('backToGame').classList.toggle('hidden', app.viewPly == null);
    updateMoveList();
    if (!g.over) app.board.setInteractive(app.viewPly == null && app.pos.side === g.userColor && app.tab !== 'review' && app.tab !== 'drills', g.userColor);
    $('btnUndo').disabled = g.over || !g.moves.length;
    $('btnResign').disabled = g.over;
    $('btnHint').disabled = g.over;
    if (!app.profile.settings.showEval && !g.over) $('evalbar').classList.add('hidden');
  }

  function updateMoveList() {
    const g = app.game, el = $('moveList');
    let h = '';
    const cur = app.viewPly == null ? g.moves.length - 1 : app.viewPly - 1;
    for (let i = 0; i < g.sans.length; i += 2) {
      h += `<div class="num">${i / 2 + 1}.</div>`;
      for (const j of [i, i + 1]) {
        if (j >= g.sans.length) { h += '<div></div>'; continue; }
        const a = g.analysis[j];
        const showCls = a && (app.profile.settings.liveCoach || g.over);
        const ci = showCls ? Coach.CLASS_INFO[a.cls] : null;
        h += `<div class="mv ${j === cur ? 'cur' : ''}" data-ply="${j}"><span>${esc(g.sans[j])}</span>${ci && a.cls !== 'good' && a.cls !== 'excellent' ? `<span class="ic cls ${ci.css}">${ci.icon}</span>` : ''}</div>`;
      }
    }
    el.innerHTML = h || '<div class="muted" style="grid-column:1/-1">No moves yet.</div>';
    el.querySelectorAll('.mv').forEach((d) => d.onclick = () => showPly(+d.dataset.ply + 1));
    el.scrollTop = el.scrollHeight;
  }

  /** Show a past position of the live game (n = number of moves played). */
  function showPly(n, analysis) {
    const g = app.game;
    if (analysis) n = analysis.ply;
    if (n >= g.moves.length && !analysis) { app.viewPly = null; app.board.setArrows([]); updateAll(); if (!g.over && app.pos.side === g.userColor) userTurn(); return; }
    app.viewPly = n;
    showTab('play');
    updateAll();
    app.board.setInteractive(false);
    app.board.setArrows(analysis ? arrowsFor(analysis) : []);
  }

  // ------------------------------------------------------------------ review
  function reviewGames() {
    const list = app.profile.games.slice().reverse();
    if (app.game && !app.game.over && app.game.moves.length) list.unshift(null); // current game placeholder
    return list;
  }

  function openReview(record) {
    showTab('review');
    renderReviewSelect(record ? record.id : null);
    loadReview(record || (app.game && app.game.record) || app.profile.games[app.profile.games.length - 1]);
  }

  function renderReviewSelect(selId) {
    const sel = $('reviewSelect');
    const games = app.profile.games.slice().reverse();
    sel.innerHTML = games.length ? games.map((g) => {
      const sc = P.userScore(g);
      const d = new Date(g.date);
      return `<option value="${g.id}" ${g.id === selId ? 'selected' : ''}>${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${sc === 1 ? 'Win' : sc === 0 ? 'Loss' : 'Draw'} · ${esc(g.opening || '')} · ${g.accuracy != null ? g.accuracy + '%' : ''}</option>`;
    }).join('') : '<option>No finished games yet</option>';
    sel.onchange = () => loadReview(app.profile.games.find((g) => g.id === sel.value));
  }

  function loadReview(game) {
    if (!game) {
      $('reviewSummary').innerHTML = '';
      $('reviewExplain').innerHTML = '<span class="muted">Finish a game to review it here.</span>';
      $('reviewMoves').innerHTML = '';
      return;
    }
    const p = new C.Position(game.startFen || C.START_FEN);
    const fens = [p.fen()], sans = [];
    for (const u of game.moves) { const m = p.uciToMove(u); sans.push(p.moveToSan(m)); p.make(m); fens.push(p.fen()); }
    app.review = { game, fens, sans, ply: 0, byPly: Object.fromEntries((game.analysis || []).map((a) => [a.ply, a])) };
    app.board.setOrientation(game.userColor);
    const c = classCounts(game.analysis || []);
    $('reviewSummary').innerHTML = `
      <div class="tile"><div class="v">${game.accuracy != null ? game.accuracy.toFixed(1) + '%' : '-'}</div><div class="l">Accuracy</div></div>
      <div class="tile"><div class="v">${c.inaccuracy} / ${c.mistake} / ${c.blunder}</div><div class="l">?! / ? / ??</div></div>
      <div class="tile"><div class="v">${P.userScore(game) === 1 ? 'Win' : P.userScore(game) === 0 ? 'Loss' : 'Draw'}</div><div class="l">${esc(game.reason || '')}</div></div>`;
    const rows = (game.analysis || []).map((a) => {
      const ci = Coach.CLASS_INFO[a.cls];
      const moveNo = Math.floor(a.ply / 2) + 1 + (a.ply % 2 ? '…' : '.');
      return `<div class="rm" data-ply="${a.ply}"><span class="cls ${ci.css}">${ci.icon} ${ci.label}</span><b>${moveNo} ${esc(a.san)}</b>${a.bestSan && a.best !== a.uci && ['inaccuracy', 'mistake', 'blunder'].includes(a.cls) ? `<span class="muted">best ${esc(a.bestSan)}</span>` : ''}<span class="loss">${a.loss >= 5 ? '-' + (a.loss / 100).toFixed(1) : ''}</span></div>`;
    });
    $('reviewMoves').innerHTML = rows.join('') || '<span class="muted">No analysed moves.</span>';
    $('reviewMoves').querySelectorAll('.rm').forEach((d) => d.onclick = () => reviewGo(+d.dataset.ply, true));
    const firstMistake = (game.analysis || []).find((a) => a.cls === 'mistake' || a.cls === 'blunder');
    reviewGo(firstMistake ? firstMistake.ply : 0, !!firstMistake);
  }

  /** In review: show position at ply (before move `ply`); with `atMove` highlight that move's analysis. */
  function reviewGo(ply, atMove) {
    const r = app.review;
    if (!r) return;
    ply = Math.max(0, Math.min(r.fens.length - 1, ply));
    r.ply = ply;
    const pos = new C.Position(r.fens[ply]);
    const last = ply > 0 ? [r.game.moves[ply - 1].slice(0, 2), r.game.moves[ply - 1].slice(2, 4)] : null;
    app.board.setPosition(pos, last);
    app.board.setInteractive(false);
    const a = r.byPly[ply];
    if (a && atMove !== false) {
      app.board.setArrows(arrowsFor(a));
      const ci = Coach.CLASS_INFO[a.cls];
      const moveNo = Math.floor(a.ply / 2) + 1 + (a.ply % 2 ? '…' : '.');
      let txt = `<span class="cls ${ci.css}">${ci.icon} ${ci.label}</span> <b>${moveNo} ${esc(a.san)}</b> ${esc(a.text.replace(/^[^.!]*[.!]\s*/, ''))}`;
      if (a.pv && a.pv.length && a.best !== a.uci && ['inaccuracy', 'mistake', 'blunder'].includes(a.cls)) txt += `<br><span class="muted small">Best line: ${esc(Coach.sanLine(a.fenBefore, a.pv, 6))}</span>`;
      if (a.threatPv && a.threatPv.length && ['mistake', 'blunder'].includes(a.cls)) {
        const fenAfter = r.fens[ply + 1];
        txt += `<br><span class="muted small">What it allowed: ${esc(Coach.sanLine(fenAfter, a.threatPv, 5))}</span>`;
      }
      if (a.tip && ['mistake', 'blunder', 'inaccuracy'].includes(a.cls)) txt += `<br><span class="small">💡 ${esc(a.tip)}</span>`;
      $('reviewExplain').innerHTML = txt;
    } else {
      app.board.setArrows([]);
      const mover = ply < r.sans.length ? (((ply % 2 === 0) ? C.WHITE : C.BLACK) === r.game.userColor ? 'Your move' : 'Shocker\'s move') : 'Final position';
      $('reviewExplain').innerHTML = ply < r.sans.length ? `<span class="muted">${mover}: ${esc(r.sans[ply])}</span>` : `<span class="muted">${mover}. ${esc(r.game.result)} by ${esc(r.game.reason)}.</span>`;
    }
    $('reviewPly').textContent = `${ply}/${r.fens.length - 1}`;
    $('reviewMoves').querySelectorAll('.rm').forEach((d) => d.classList.toggle('cur', +d.dataset.ply === ply && atMove !== false));
  }

  function reviewNav(dir) {
    const r = app.review;
    if (!r) return;
    if (dir === 'start') reviewGo(0, true);
    else if (dir === 'end') reviewGo(r.fens.length - 1, true);
    else if (dir === 'prev') reviewGo(r.ply - 1, true);
    else if (dir === 'next') reviewGo(r.ply + 1, true);
  }

  function nextMistake() {
    const r = app.review;
    if (!r) return;
    const list = (r.game.analysis || []).filter((a) => a.cls === 'mistake' || a.cls === 'blunder' || a.cls === 'inaccuracy');
    const nxt = list.find((a) => a.ply > r.ply) || list[0];
    if (nxt) reviewGo(nxt.ply, true);
  }

  // ------------------------------------------------------------------ habits
  function renderHabits() {
    const s = app.stats, el = $('habitsContent');
    if (!s.games) {
      el.innerHTML = `<p>No games yet. Play Shocker and this page fills up with your habits: where you lose accuracy, which mistakes you repeat, which openings hurt you - and exactly how the bot is adapting to beat you.</p>`;
      return;
    }
    const pct = (x) => Math.round(x * 100) + '%';
    const ph = s.phase;
    const avgLoss = (x) => (x.moves ? Math.round(x.loss / x.moves) : 0);
    let h = `<div class="tiles">
      <div class="tile"><div class="v">${s.games}</div><div class="l">Games · ${s.wins}W ${s.draws}D ${s.losses}L</div></div>
      <div class="tile"><div class="v">${s.avgAccuracy != null ? s.avgAccuracy.toFixed(1) + '%' : '-'}</div><div class="l">Average accuracy</div></div>
      <div class="tile"><div class="v">≈${app.profile.adaptive.botRating}</div><div class="l">Adaptive bot level</div></div>
      <div class="tile"><div class="v">≈${app.profile.adaptive.userRating}</div><div class="l">Your estimated rating</div></div>
      <div class="tile"><div class="v">${s.knownPositions}</div><div class="l">Positions the bot remembers</div></div>
      <div class="tile"><div class="v">${s.trapPositions}</div><div class="l">Positions where your habit is a mistake</div></div>
    </div>`;
    h += `<div class="box-title">How Shocker is adapting to you</div>` + app.adapt.notes.map((n) => `<div class="adapt"><span class="ai">${n.icon}</span><span>${esc(n.text)}</span></div>`).join('');
    const focus = P.focusAreas(s);
    if (focus.length) h += `<div class="box-title">Your habits to fix</div>` + focus.map((f) => `<div class="focus"><b>${esc(f.label)}</b>${esc(f.tip)}</div>`).join('');
    if (app.profile.adaptive.history.length) h += `<div class="box-title">Adaptive bot level after each game (it rises as you improve)</div><div id="chRating"></div>`;
    h += `<div class="box-title">Accuracy per game (last 30)</div><div id="chAcc"></div>`;
    h += `<div class="box-title">Average loss per move by game phase (centipawns, lower is better)</div><div id="chPhase"></div>`;
    h += `<div class="box-title">Mistake themes (weighted: blunder 3, mistake 2, inaccuracy 1)</div><div id="chThemes"></div>`;
    const ops = Object.entries(s.openings).sort((a, b) => b[1].games - a[1].games).slice(0, 10);
    h += `<div class="box-title">Openings</div><table class="data"><tr><th>Opening</th><th>Games</th><th>Score</th><th>Accuracy</th></tr>` +
      ops.map(([n, o]) => `<tr><td>${esc(n)}</td><td class="n">${o.games}</td><td class="n">${pct(o.pts / o.games)}</td><td class="n">${o.accN ? (o.acc / o.accN).toFixed(1) + '%' : '-'}</td></tr>`).join('') + '</table>';
    const castleAvg = s.castledGames ? Math.round(s.castlePlySum / s.castledGames / 2) + 1 : null;
    h += `<div class="box-title">Tendencies</div><table class="data">
      <tr><td>You castle in</td><td class="n">${pct(s.castledGames / s.games)} of games${castleAvg ? ', around move ' + castleAvg : ''}</td></tr>
      <tr><td>Early queen sorties</td><td class="n">${pct(s.earlyQueenGames / s.games)} of games</td></tr>
      <tr><td>Score as White / Black</td><td class="n">${s.byColor[0].g ? pct(s.byColor[0].pts / s.byColor[0].g) : '-'} / ${s.byColor[1].g ? pct(s.byColor[1].pts / s.byColor[1].g) : '-'}</td></tr>
      <tr><td>Moves: best · good · ?! · ? · ??</td><td class="n">${s.classes.best} · ${s.classes.excellent + s.classes.good} · ${s.classes.inaccuracy} · ${s.classes.mistake} · ${s.classes.blunder}</td></tr>
    </table>`;
    el.innerHTML = h;
    const rh = app.profile.adaptive.history.slice(-40);
    if (rh.length) {
      const pts = [{ label: 'start', y: rh[0].botBefore, tip: `Start: ≈${rh[0].botBefore}` }].concat(rh.map((h) => ({
        label: new Date(h.date).toLocaleDateString(), y: h.bot,
        tip: `${new Date(h.date).toLocaleDateString()}<br>${h.score === 1 ? 'Win' : h.score === 0 ? 'Loss' : 'Draw'}${h.accuracy != null ? ', accuracy ' + h.accuracy + '%' : ''}<br>Bot level ≈${h.botBefore} → ≈${h.bot}<br>Your estimate ≈${h.user}`,
      })));
      const ys = pts.map((p) => p.y);
      const lo = Math.floor((Math.min(...ys) - 50) / 100) * 100, hi = Math.ceil((Math.max(...ys) + 50) / 100) * 100;
      Charts.line($('chRating'), pts, { yMin: lo, yMax: hi, ticks: [lo, (lo + hi) / 2, hi], title: 'Adaptive bot level', headers: ['Game', 'Bot level'] });
    }
    const trend = s.accuracyTrend.slice(-30);
    if (trend.length) {
      Charts.line($('chAcc'), trend.map((t, i) => ({
        label: new Date(t.date).toLocaleDateString(), y: t.accuracy,
        tip: `${new Date(t.date).toLocaleDateString()}<br>Accuracy ${t.accuracy}% · ${t.result === 1 ? 'Win' : t.result === 0 ? 'Loss' : 'Draw'}`,
      })), { yMin: 0, yMax: 100, ticks: [0, 50, 100], title: 'Accuracy per game', headers: ['Game date', 'Accuracy %'] });
    }
    Charts.hbar($('chPhase'), ['opening', 'middlegame', 'endgame'].map((k) => ({
      label: k[0].toUpperCase() + k.slice(1), value: avgLoss(ph[k]), display: ph[k].moves ? avgLoss(ph[k]) + ' cp' : 'n/a',
      tip: `${k}: ${avgLoss(ph[k])} cp/move over ${ph[k].moves} moves, ${ph[k].errors} mistakes+blunders`,
    })), { title: 'Average loss by phase', headers: ['Phase', 'Avg loss'] });
    const th = Object.entries(s.themes).sort((a, b) => b[1] - a[1]).slice(0, 8);
    if (th.length) Charts.hbar($('chThemes'), th.map(([t, w]) => ({ label: Coach.THEMES[t] ? Coach.THEMES[t].label : t, value: w })), { title: 'Mistake themes', headers: ['Theme', 'Weight'] });
    else $('chThemes').innerHTML = '<p class="muted">No mistakes recorded yet.</p>';
  }

  // ------------------------------------------------------------------ drills
  function renderDrills() {
    const el = $('drillContent');
    const total = app.profile.drills.length;
    if (!total) {
      el.innerHTML = '<p>Your drill queue is empty. Every mistake and blunder you make against Shocker becomes a puzzle here: find the move you missed. Solved puzzles come back later (spaced repetition) until the habit is gone.</p>';
      app.drill = null;
      return;
    }
    app.drillSkip = app.drillSkip || new Set();
    const d = P.nextDrill(app.profile, app.drillSkip);
    if (!d) {
      const nextDue = Math.min(...app.profile.drills.map((x) => x.due));
      el.innerHTML = `<p class="ok">All caught up!</p><p class="muted">${total} puzzles from your games. Next one is due ${new Date(nextDue).toLocaleString()}.</p><button id="drillAgain">Practice anyway</button>`;
      $('drillAgain').onclick = () => { app.profile.drills.forEach((x) => { x.due = Math.min(x.due, Date.now()); }); app.drillSkip.clear(); renderDrills(); };
      app.drill = null;
      return;
    }
    app.drill = { d, done: false };
    const pos = new C.Position(d.fen);
    app.board.setOrientation(pos.side);
    app.board.setPosition(pos, null);
    app.board.setArrows([]);
    app.board.setMarks({});
    app.board.setInteractive(true, pos.side);
    const themes = (d.themes || []).filter((t) => Coach.THEMES[t]).map((t) => Coach.THEMES[t].label).join(', ');
    el.innerHTML = `<div class="drill-card">
      <b>Find the best move for ${pos.side === C.WHITE ? 'White' : 'Black'}.</b><br>
      <span class="muted small">From one of your games: you played ${esc(d.playedSan)} here (${esc(d.cls)}${themes ? ' - ' + esc(themes) : ''}). Solved ${d.solved}/${d.attempts} · box ${d.box}/5</span>
      <div id="drillFeedback" style="margin-top:8px"></div></div>
      <div class="row"><button id="drillShow">Show answer</button><button id="drillNext" class="primary hidden">Next puzzle</button></div>
      <p class="muted small">${app.profile.drills.filter((x) => x.due <= Date.now()).length} due · ${total} total</p>`;
    $('drillShow').onclick = () => drillReveal(false);
    $('drillNext').onclick = () => { app.drillSkip.add(d.id); renderDrills(); };
  }

  async function drillMove(uci) {
    const dr = app.drill;
    if (!dr || dr.done) return;
    const d = dr.d;
    const pos = new C.Position(d.fen);
    app.board.setInteractive(false);
    let correct = uci === d.best;
    let note = '';
    if (!correct) {
      $('drillFeedback').innerHTML = '<span class="muted">Checking…</span>';
      try {
        const [b, a] = await Promise.all([
          app.coach.go({ fen: d.fen, moves: [], timeMs: 600, maxDepth: 16 }),
          app.coach.go({ fen: d.fen, moves: [uci], timeMs: 600, maxDepth: 16 }),
        ]);
        const before = Coach.scoreCp(b), after = -Coach.scoreCp(a);
        if (before - after <= 40) { correct = true; note = ' (not the move I had in mind, but it works just as well)'; }
      } catch (e) { /* cancelled */ }
    }
    const m = pos.uciToMove(uci);
    const san = pos.moveToSan(m);
    pos.make(m);
    app.board.setPosition(pos, [uci.slice(0, 2), uci.slice(2, 4)]);
    app.board.setMarks({ [uci.slice(2, 4)]: correct ? 'good' : 'bad' });
    $('drillFeedback').innerHTML = correct ? `<span class="ok">✓ Correct! ${esc(san)}${esc(note)}</span>` : `<span class="bad">✗ ${esc(san)} isn't it.</span>`;
    dr.done = true;
    P.gradeDrill(d, correct);
    save();
    refreshKnowledge();
    if (!correct) setTimeout(() => drillReveal(true), 600); else $('drillNext').classList.remove('hidden');
  }

  function drillReveal(graded) {
    const dr = app.drill;
    if (!dr) return;
    const d = dr.d;
    if (!dr.done && !graded) { P.gradeDrill(d, false); dr.done = true; save(); refreshKnowledge(); }
    const pos = new C.Position(d.fen);
    app.board.setPosition(pos, null);
    app.board.setMarks({});
    app.board.setArrows([{ from: d.best.slice(0, 2), to: d.best.slice(2, 4), color: '#0aac23', title: 'Best' }, { from: d.played.slice(0, 2), to: d.played.slice(2, 4), color: '#dc3c3d', title: 'You played' }]);
    app.board.setInteractive(false);
    $('drillFeedback').innerHTML += `<div style="margin-top:6px">The move was <b>${esc(d.bestSan)}</b>. ${esc((d.text || '').replace(/^[^.!]*[.!]\s*/, ''))}</div>`;
    $('drillShow').classList.add('hidden');
    $('drillNext').classList.remove('hidden');
  }

  // ------------------------------------------------------------------ tabs / settings / modal
  function showTab(name) {
    const prev = app.tab;
    app.tab = name;
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('hidden', p.id !== 'tab-' + name));
    if (name === 'habits') renderHabits();
    if (name === 'drills') renderDrills();
    if (name === 'review' && prev !== 'review') openReview(null);
    if ((name === 'play' || name === 'habits' || name === 'settings') && app.game && (prev === 'review' || prev === 'drills')) {
      app.drill = null;
      app.board.setOrientation(app.game.userColor);
      app.board.setArrows([]);
      app.board.setMarks({});
      updateAll();
      if (!app.game.over && app.pos.side === app.game.userColor && app.viewPly == null) userTurn();
    }
  }

  function openModal() { $('modal').classList.remove('hidden'); }
  function closeModal() { $('modal').classList.add('hidden'); }

  function syncSettingsForm() {
    const s = app.profile.settings;
    $('setLevel').innerHTML = Object.entries(LEVELS).map(([k, v]) => `<option value="${k}" ${k === s.level ? 'selected' : ''}>${esc(v.label)}</option>`).join('');
    $('setColor').value = s.color;
    $('setLiveCoach').checked = s.liveCoach;
    $('setHabitAlerts').checked = s.habitAlerts;
    $('setShowEval').checked = s.showEval;
    $('dataWhere').textContent = ShockerStorage.where();
    $('saveWhere').textContent = ShockerStorage.mode === 'server' ? '● saved locally' : '● saved in browser';
  }

  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function bindUI() {
    $('btnNew').onclick = newGameDialog;
    $('btnUndo').onclick = takeback;
    $('btnHint').onclick = hint;
    $('btnResign').onclick = resign;
    $('btnFlip').onclick = () => app.board.setOrientation(app.board.orientation ^ 1);
    $('btnLive').onclick = () => showPly(Infinity);
    document.querySelectorAll('.tabs button').forEach((b) => b.onclick = () => showTab(b.dataset.tab));
    document.querySelectorAll('[data-nav]').forEach((b) => b.onclick = () => reviewNav(b.dataset.nav));
    $('btnNextMistake').onclick = nextMistake;
    $('modal').onclick = (e) => { if (e.target === $('modal')) closeModal(); };
    document.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
      if (app.tab === 'review') {
        if (e.key === 'ArrowLeft') reviewNav('prev');
        if (e.key === 'ArrowRight') reviewNav('next');
      } else if (app.tab === 'play' && app.game) {
        const n = app.viewPly == null ? app.game.moves.length : app.viewPly;
        if (e.key === 'ArrowLeft' && n > 0) showPly(n - 1);
        if (e.key === 'ArrowRight') showPly(n + 1);
      }
    });
    const s = app.profile.settings;
    $('setLevel').onchange = (e) => { s.level = e.target.value; save(); };
    $('setColor').onchange = (e) => { s.color = e.target.value; save(); };
    $('setLiveCoach').onchange = (e) => { s.liveCoach = e.target.checked; save(); updateMoveList(); };
    $('setHabitAlerts').onchange = (e) => { s.habitAlerts = e.target.checked; save(); };
    $('setShowEval').onchange = (e) => { s.showEval = e.target.checked; save(); $('evalbar').classList.toggle('hidden', !e.target.checked); };
    $('btnExport').onclick = () => download('shocker-chess-profile.json', JSON.stringify(app.profile), 'application/json');
    $('btnPgn').onclick = () => download('shocker-chess-games.pgn', app.profile.games.map(P.toPgn).join('\n'), 'application/x-chess-pgn');
    $('fileImport').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (!data || !Array.isArray(data.games)) throw new Error('Not a Shocker Chess profile');
        if (!confirm(`Replace your current profile with this one (${data.games.length} games)?`)) return;
        app.profile = P.normalize(data);
        await save(true);
        location.reload();
      } catch (err) { alert('Import failed: ' + err.message); }
    };
    $('btnResetLevel').onclick = () => {
      if (!confirm('Reset the adaptive bot back to ≈1500?')) return;
      P.resetAdaptive(app.profile);
      save(true);
      if (app.game && !app.game.moves.length) { app.game.botRating = app.profile.adaptive.botRating; $('botSub').textContent = levelText(); }
      alert('Adaptive level reset to ≈1500. It applies from your next game.');
    };
    $('btnReset').onclick = async () => {
      if (!confirm('Erase all games, habits and drills? The bot will forget everything about you.')) return;
      app.profile = P.emptyProfile();
      await save(true);
      location.reload();
    };
    // responsive board size
    const fit = () => {
      const w = window.innerWidth, h = window.innerHeight;
      const avail = Math.min(w < 1000 ? w - (w < 600 ? 30 : 70) : w - 540, w < 600 ? 9999 : h - 200);
      const sq = Math.max(36, Math.min(88, Math.floor(avail / 8)));
      document.documentElement.style.setProperty('--sq', sq + 'px');
    };
    window.addEventListener('resize', fit);
    fit();
  }

  async function init() {
    const stored = await ShockerStorage.load();
    app.profile = P.normalize(stored);
    refreshKnowledge();
    app.bot = new EngineClient();
    app.coach = new EngineClient();
    app.board = new BoardView($('board'), { onMove: onBoardMove });
    bindUI();
    syncSettingsForm();
    window.addEventListener('beforeunload', () => ShockerStorage.flush());
    await startGame();
    window.shocker = app; // handy for debugging / tests
  }

  init();
})();
