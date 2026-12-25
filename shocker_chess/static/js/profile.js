/*
 * Shocker Chess - player profile & learning.
 * Everything the bot knows about you lives here: every move you've made in every position,
 * how those moves turned out, mistake themes per game phase, openings, and your drill queue.
 */
(function (root) {
  'use strict';
  const C = root.ChessCore || (typeof require === 'function' ? require('./chess-core.js') : null);
  const Book = root.ShockerBook || (typeof require === 'function' ? require('./book.js') : null);
  const Coach = root.ShockerCoach || (typeof require === 'function' ? require('./coach.js') : null);

  const MAX_POSITIONS = 40000;
  const MAX_GAMES = 500;
  const START_RATING = 1500, MIN_RATING = 600, MAX_RATING = 2800;

  // Raw strength ladder: setting -> engine settings (interpolated). depth 64 = unlimited (time-limited).
  // The raw setting numbers are only knob positions; CALIBRATION below maps them to measured strength.
  const LADDER = [
    [100, 1, 800, 200, 0], [300, 1, 420, 200, 0.32], [600, 1, 260, 250, 0.22], [900, 1, 170, 300, 0.15], [1200, 2, 100, 400, 0.10],
    [1500, 3, 55, 600, 0.06], [1800, 4, 28, 800, 0.03], [2000, 6, 14, 1000, 0.015],
    [2200, 9, 6, 1400, 0], [2400, 64, 0, 2000, 0], [2600, 64, 0, 2800, 0], [2800, 64, 0, 3500, 0],
  ]; // [setting, maxDepth, noise, timeMs, carelessChance]

  // Measured strength of each raw setting, on the Stockfish UCI_Elo scale (tools/calibrate.js:
  // 40 games per point vs Stockfish 16 with UCI_LimitStrength at 300 ms/move; settings below Stockfish's
  // 1320 floor were measured against already-calibrated settings). [setting, measured Elo], increasing.
  const CALIBRATION = [
    [100, 400], [300, 700], [600, 780], [900, 850], [1050, 1330], [1200, 1385], [1300, 1395], [1500, 1675], [1800, 1750],
    [2000, 2080], [2050, 2390], [2100, 2600], [2200, 2660], [2400, 2785], [2600, 2810], [2800, 2820],
  ];

  /** Engine settings for a raw ladder setting (uncalibrated knob position). */
  function rawLadderParams(setting) {
    const r = Math.max(LADDER[0][0], Math.min(LADDER[LADDER.length - 1][0], setting));
    let i = 0;
    while (i < LADDER.length - 2 && LADDER[i + 1][0] <= r) i++;
    const a = LADDER[i], b = LADDER[i + 1];
    const t = Math.max(0, Math.min(1, (r - a[0]) / (b[0] - a[0])));
    const lerp = (x, y) => x + (y - x) * t;
    const dA = a[1] === 64 ? 14 : a[1], dB = b[1] === 64 ? 14 : b[1];
    const d = Math.round(lerp(dA, dB));
    return {
      setting: Math.round(r),
      maxDepth: d >= 14 ? 64 : d,
      noise: Math.round(lerp(a[2], b[2])),
      timeMs: Math.round(lerp(a[3], b[3])),
      careless: lerp(a[4], b[4]),
    };
  }

  /** Raw ladder setting whose measured strength is `rating` (inverse of CALIBRATION). */
  function settingForRating(rating) {
    const c = CALIBRATION;
    if (rating <= c[0][1]) return c[0][0];
    for (let i = 1; i < c.length; i++) {
      if (rating <= c[i][1]) return c[i - 1][0] + (c[i][0] - c[i - 1][0]) * (rating - c[i - 1][1]) / (c[i][1] - c[i - 1][1]);
    }
    return c[c.length - 1][0];
  }

  /** Engine settings for a bot rating (calibrated: the bot plays at about this Elo). */
  function adaptiveParams(rating) {
    const r = Math.max(MIN_RATING, Math.min(MAX_RATING, rating));
    return Object.assign(rawLadderParams(settingForRating(r)), {
      rating: Math.round(r),
      model: r >= 1200,
      style: r >= 1800,
      fullExploit: r >= 2400,
      exploitCap: Math.round(Math.max(40, Math.min(250, 40 + (r - 1200) / 1200 * 210))),
    });
  }

  /**
   * After an adaptive game: move the bot's rating toward your level. Good games raise it
   * gradually; poor losses lower it a little. Also keeps an Elo-style estimate of your rating.
   */
  function updateAdaptive(profile, game) {
    const ad = profile.adaptive;
    const s = userScore(game);
    const acc = game.accuracy != null ? game.accuracy : 65;
    const assisted = (game.hints || 0) + (game.takebacks || 0) > 0;
    const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
    let delta, why;
    if (s === 1) {
      delta = 30 + clamp((acc - 70) * 0.8, -10, 20);
      const recent = ad.history.slice(-1);
      if (recent.length && recent[0].score === 1) { delta += 10; why = 'win streak'; } else why = 'you won';
      if (assisted) { delta /= 2; why += ' (with hints/takebacks: half credit)'; }
    } else if (s === 0.5) {
      delta = 10 + clamp((acc - 75) * 0.6, -10, 10);
      why = 'draw';
      if (assisted) delta /= 2;
    } else if (acc >= 85) {
      delta = 0; why = 'loss, but you played accurately';
    } else {
      delta = -clamp(15 + (75 - acc) * 0.5, 10, 35);
      why = 'loss';
    }
    delta = Math.round(delta);
    const before = ad.botRating, userBefore = ad.userRating;
    ad.botRating = clamp(before + delta, MIN_RATING, MAX_RATING);
    const n = ad.history.length;
    const K = n < 10 ? 40 : 24;
    const expected = 1 / (1 + Math.pow(10, (before - userBefore) / 400));
    ad.userRating = Math.round(clamp(userBefore + K * (s - expected), 100, 3200));
    ad.history.push({ id: game.id, date: game.date, bot: ad.botRating, botBefore: before, user: ad.userRating, score: s, accuracy: game.accuracy });
    if (ad.history.length > MAX_GAMES) ad.history = ad.history.slice(-MAX_GAMES);
    return { before, after: ad.botRating, delta: ad.botRating - before, userBefore, userAfter: ad.userRating, why };
  }

  function resetAdaptive(profile, rating) {
    profile.adaptive.botRating = rating || START_RATING;
  }

  function emptyProfile() {
    return {
      version: 1,
      name: 'You',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      settings: { level: 'adaptive', color: 'random', liveCoach: true, habitAlerts: true, showEval: false, sound: false },
      games: [],
      userMoves: {}, // posKey -> {uci: [count, totalLoss]}
      botBook: {},   // posKey -> {uci: [count, botPoints]}
      drills: [],
      adaptive: { botRating: START_RATING, userRating: START_RATING, history: [] },
      learn: { done: {} }, // lesson id -> time completed
    };
  }

  function normalize(p) {
    const base = emptyProfile();
    if (!p || typeof p !== 'object') return base;
    const out = Object.assign(base, p);
    out.settings = Object.assign(emptyProfile().settings, p.settings || {});
    out.games = Array.isArray(p.games) ? p.games : [];
    out.userMoves = p.userMoves || {};
    out.botBook = p.botBook || {};
    out.drills = Array.isArray(p.drills) ? p.drills : [];
    out.learn = { done: (p.learn && p.learn.done) || {} };
    if (!p.adaptive || typeof p.adaptive.botRating !== 'number') {
      // older profiles: switch to the adaptive level once
      out.adaptive = { botRating: START_RATING, userRating: START_RATING, history: [] };
      out.settings.level = 'adaptive';
    }
    return out;
  }

  function userScore(game) {
    if (game.result === '1/2-1/2') return 0.5;
    const whiteWon = game.result === '1-0';
    return (whiteWon === (game.userColor === C.WHITE)) ? 1 : 0;
  }

  /** Record a finished game into the profile. */
  function learnFromGame(profile, game) {
    const p = new C.Position(game.startFen || C.START_FEN);
    const analysisByPly = {};
    for (const a of game.analysis || []) analysisByPly[a.ply] = a;
    const botPts = 1 - userScore(game);
    game.moves.forEach((uci, ply) => {
      const key = p.key();
      if (p.side === game.userColor) {
        const e = profile.userMoves[key] || (profile.userMoves[key] = {});
        const rec = e[uci] || (e[uci] = [0, 0]);
        rec[0]++;
        const a = analysisByPly[ply];
        rec[1] += a ? Math.min(1000, a.loss) : 0;
      } else if (ply < 24) {
        const e = profile.botBook[key] || (profile.botBook[key] = {});
        const rec = e[uci] || (e[uci] = [0, 0]);
        rec[0]++; rec[1] += botPts;
      }
      const m = p.uciToMove(uci);
      if (!m) return;
      p.make(m);
    });
    // drills from real mistakes
    for (const a of game.analysis || []) {
      if ((a.cls === 'mistake' || a.cls === 'blunder') && a.best) {
        profile.drills.push({
          id: game.id + ':' + a.ply, gameId: game.id, fen: a.fenBefore, best: a.best, bestSan: a.bestSan,
          played: a.uci, playedSan: a.san, themes: a.themes, cls: a.cls, text: a.text,
          box: 0, due: 0, attempts: 0, solved: 0,
        });
      }
    }
    if (profile.drills.length > 400) profile.drills = profile.drills.slice(-400);
    profile.games.push(game);
    if (profile.games.length > MAX_GAMES) profile.games = profile.games.slice(-MAX_GAMES);
    // keep the position tree bounded (drop oldest keys)
    const keys = Object.keys(profile.userMoves);
    if (keys.length > MAX_POSITIONS) for (const k of keys.slice(0, keys.length - MAX_POSITIONS)) delete profile.userMoves[k];
    profile.updatedAt = Date.now();
  }

  /** Opponent model for the engine: positions where we know what you play. */
  function engineModel(profile, userColor) {
    const side = userColor === C.WHITE ? ' w ' : ' b ';
    const entries = [];
    for (const key in profile.userMoves) {
      if (!key.includes(side)) continue;
      const e = profile.userMoves[key];
      const moves = Object.keys(e).map((uci) => ({ uci, n: e[uci][0] }));
      entries.push({ fen: key + ' 0 1', moves });
    }
    return entries;
  }

  /** If you've been in this position before and your habitual move here went badly, warn. */
  function habitAlert(profile, key) {
    const e = profile.userMoves[key];
    if (!e) return null;
    let top = null, total = 0;
    for (const uci in e) {
      total += e[uci][0];
      if (!top || e[uci][0] > e[top][0]) top = uci;
    }
    const [n, loss] = e[top];
    const avg = loss / n;
    if (avg < 80) return null;
    return { uci: top, times: n, total, avgLoss: Math.round(avg) };
  }

  /**
   * Expected centipawns you have historically lost from this position onward (you to move),
   * following your recorded habits and the bot replies that lead back into positions we know.
   */
  function trapScore(profile, pos, depth) {
    const e = profile.userMoves[pos.key()];
    if (!e) return 0;
    let total = 0;
    for (const u in e) total += e[u][0];
    let score = 0;
    for (const u in e) {
      const [n, loss] = e[u];
      let v = loss / n;
      if (depth > 0) {
        const m = pos.uciToMove(u);
        if (m) { pos.make(m); v += 0.8 * bestFollowup(profile, pos, depth - 1); pos.unmake(); }
      }
      score += (n / total) * v;
    }
    return score * Math.min(1, total / 2);
  }

  function bestFollowup(profile, pos, depth) {
    let best = 0;
    for (const m of pos.legalMoves()) {
      pos.make(m);
      if (profile.userMoves[pos.key()]) best = Math.max(best, trapScore(profile, pos, depth));
      pos.unmake();
    }
    return best;
  }

  /** Pick a bot opening move: book moves, re-weighted by how well each has worked against you. */
  function chooseBookMove(profile, pos, ply, exploit = true) {
    if (ply >= 16) return null;
    const key = pos.key();
    const fromBook = Book.movesFor(key);
    const learned = profile.botBook[key] || {};
    const cands = new Map();
    for (const b of fromBook) cands.set(b.uci, { uci: b.uci, w: b.weight });
    for (const uci in learned) {
      const [n, pts] = learned[uci];
      if (!cands.has(uci) && n >= 2 && pts / n >= 0.75) cands.set(uci, { uci, w: 1 }); // moves that have crushed you
    }
    if (!cands.size) return null;
    const list = [];
    for (const c of cands.values()) {
      if (!pos.uciToMove(c.uci)) continue;
      const rec = learned[c.uci];
      let w = c.w;
      if (rec) {
        const score = (rec[1] + 0.5) / (rec[0] + 1); // smoothed bot score with this move
        w *= Math.pow(0.25 + score, 3) * 2;
      }
      // steer toward the parts of your opening tree where you have gone wrong before
      const m = pos.uciToMove(c.uci);
      pos.make(m);
      const ts = exploit ? trapScore(profile, pos, 2) : 0;
      pos.unmake();
      w *= 1 + Math.min(ts, 600) / 25;
      list.push({ uci: c.uci, w, ts });
    }
    if (!list.length) return null;
    const sum = list.reduce((s, c) => s + c.w, 0);
    let r = Math.random() * sum;
    for (const c of list) { r -= c.w; if (r <= 0) return c.uci; }
    return list[list.length - 1].uci;
  }

  /**
   * The bot's opening decision: a book move, unless a known weak spot of yours is one move away
   * (then the engine, with its opponent model, takes over to steer you into it). Returns uci or null.
   */
  function botOpeningMove(profile, pos, ply, exploit) {
    if (exploit) {
      for (const m of pos.legalMoves()) {
        pos.make(m);
        const al = habitAlert(profile, pos.key());
        pos.unmake();
        if (al) return null;
      }
    }
    return chooseBookMove(profile, pos, ply, exploit);
  }

  /** Aggregate statistics about your play. */
  function computeStats(profile) {
    const games = profile.games;
    const s = {
      games: games.length, wins: 0, draws: 0, losses: 0,
      byColor: [{ g: 0, pts: 0 }, { g: 0, pts: 0 }],
      accuracyTrend: [], avgAccuracy: null,
      phase: { opening: { moves: 0, loss: 0, errors: 0 }, middlegame: { moves: 0, loss: 0, errors: 0 }, endgame: { moves: 0, loss: 0, errors: 0 } },
      themes: {}, classes: { best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
      openings: {}, castledGames: 0, castlePlySum: 0, earlyQueenGames: 0, totalUserMoves: 0,
      piecesHung: {}, knownPositions: 0, trapPositions: 0, recentForm: [],
    };
    for (const g of games) {
      const sc = userScore(g);
      if (sc === 1) s.wins++; else if (sc === 0) s.losses++; else s.draws++;
      s.byColor[g.userColor].g++; s.byColor[g.userColor].pts += sc;
      if (g.accuracy != null) s.accuracyTrend.push({ id: g.id, date: g.date, accuracy: g.accuracy, result: sc });
      const op = g.opening || 'Unknown';
      const o = s.openings[op] || (s.openings[op] = { games: 0, pts: 0, acc: 0, accN: 0, asWhite: 0 });
      o.games++; o.pts += sc; if (g.accuracy != null) { o.acc += g.accuracy; o.accN++; }
      if (g.userColor === C.WHITE) o.asWhite++;
      let castled = false, earlyQ = false;
      for (const a of g.analysis || []) {
        s.totalUserMoves++;
        const ph = s.phase[a.phase] || s.phase.middlegame;
        ph.moves++; ph.loss += Math.min(a.loss, 500);
        if (a.cls === 'mistake' || a.cls === 'blunder') ph.errors++;
        s.classes[a.cls] = (s.classes[a.cls] || 0) + 1;
        if (a.cls === 'inaccuracy' || a.cls === 'mistake' || a.cls === 'blunder') {
          const w = a.cls === 'blunder' ? 3 : a.cls === 'mistake' ? 2 : 1;
          for (const t of a.themes || []) s.themes[t] = (s.themes[t] || 0) + w;
        }
        if (/^O-O/.test(a.san) && !castled) { castled = true; s.castlePlySum += a.ply; }
        if (a.ply < 16 && a.piece === C.QUEEN && !/x/.test(a.san)) earlyQ = true;
      }
      if (castled) s.castledGames++;
      if (earlyQ) s.earlyQueenGames++;
    }
    s.recentForm = games.slice(-10).map(userScore);
    const accs = s.accuracyTrend.map((x) => x.accuracy);
    if (accs.length) s.avgAccuracy = accs.reduce((a, b) => a + b, 0) / accs.length;
    for (const k in profile.userMoves) {
      s.knownPositions++;
      const e = profile.userMoves[k];
      for (const u in e) if (e[u][1] / e[u][0] >= 80) { s.trapPositions++; break; }
    }
    return s;
  }

  /**
   * Translate your weaknesses into engine style weights, plus a human readable list of
   * what the bot is doing to exploit you.
   */
  function deriveStyle(profile, stats) {
    stats = stats || computeStats(profile);
    const st = { tradeBias: 0, kingAttack: 0, contempt: 10, exploitCap: 80 };
    const notes = [];
    const ph = stats.phase;
    const avg = (x) => (x.moves ? x.loss / x.moves : 0);
    const eg = avg(ph.endgame), mg = avg(ph.middlegame), op = avg(ph.opening);
    const totalThemes = Object.values(stats.themes).reduce((a, b) => a + b, 0) || 1;
    const frac = (...ts) => ts.reduce((a, t) => a + (stats.themes[t] || 0), 0) / totalThemes;

    if (ph.endgame.moves >= 12 && eg > mg * 1.25 && eg > 25) {
      st.tradeBias = Math.min(1, (eg / Math.max(mg, 10) - 1));
      notes.push({ icon: '⇄', text: `Your endgames are your weakest phase (avg loss ${Math.round(eg)} cp/move vs ${Math.round(mg)} in the middlegame), so I trade pieces to get you there.` });
    } else if (ph.middlegame.moves >= 20 && mg > eg * 1.25 && mg > 25) {
      st.tradeBias = -Math.min(0.8, (mg / Math.max(eg, 10) - 1) * 0.6);
      notes.push({ icon: '⚔', text: `You make most errors in complicated middlegames (avg loss ${Math.round(mg)} cp/move), so I keep pieces on the board.` });
    }
    const tactical = frac('hung_piece', 'ignored_threat', 'fork', 'missed_tactic', 'bad_trade');
    if (stats.totalUserMoves >= 30 && tactical > 0.35) {
      if (st.tradeBias > 0) {
        notes.push({ icon: '✶', text: `${Math.round(tactical * 100)}% of your errors are tactical (hanging pieces, forks, ignored threats). I look for those shots on the way to the endgame.` });
      } else {
        st.tradeBias = Math.min(st.tradeBias, -0.3);
        notes.push({ icon: '✶', text: `${Math.round(tactical * 100)}% of your errors are tactical (hanging pieces, forks, ignored threats). I keep the position sharp to create more chances.` });
      }
    }
    const kingIssues = frac('king_safety', 'allowed_mate');
    if (stats.totalUserMoves >= 30 && kingIssues > 0.12) {
      st.kingAttack = Math.min(2, 0.6 + kingIssues * 5);
      notes.push({ icon: '♚', text: `Your king safety slips (${Math.round(kingIssues * 100)}% of your errors), so I aim my pieces at your king.` });
    }
    if (stats.games >= 3) {
      const botScore = 1 - (stats.wins + stats.draws * 0.5) / stats.games;
      if (botScore >= 0.6) { st.contempt = 35; notes.push({ icon: '⊘', text: `I've scored ${Math.round(botScore * 100)}% against you, so I avoid draws and play for the win.` }); }
    }
    st.exploitCap = Math.min(250, 80 + stats.games * 12);
    if (stats.trapPositions) notes.push({ icon: '◎', text: `I remember your moves in ${stats.knownPositions} positions, including ${stats.trapPositions} where your usual move is a mistake. I steer the game toward those.` });
    else if (stats.knownPositions) notes.push({ icon: '◎', text: `I remember your moves in ${stats.knownPositions} positions and predict your replies there.` });
    const worstOpening = Object.entries(stats.openings).filter(([, o]) => o.games >= 2).sort((a, b) => a[1].pts / a[1].games - b[1].pts / b[1].games)[0];
    if (worstOpening && worstOpening[1].pts / worstOpening[1].games < 0.5) notes.push({ icon: '♞', text: `You score only ${Math.round(worstOpening[1].pts / worstOpening[1].games * 100)}% in the ${worstOpening[0]}. My opening book favors the lines that have beaten you.` });
    if (op > 40 && ph.opening.moves >= 20) notes.push({ icon: '⚑', text: `Your opening play leaks ${Math.round(op)} cp per move - I play principled, fast development to punish it.` });
    if (!notes.length) notes.push({ icon: '…', text: 'Play a few games - I start exploiting your habits as soon as I have data.' });
    return { style: st, notes };
  }

  /** Coaching focus areas: your top habits to fix, with tips. */
  function focusAreas(stats) {
    return Object.entries(stats.themes)
      .filter(([t]) => t !== 'passive')
      .sort((a, b) => b[1] - a[1]).slice(0, 4)
      .map(([t, w]) => ({ theme: t, weight: w, label: Coach.THEMES[t] ? Coach.THEMES[t].label : t, tip: Coach.THEMES[t] ? Coach.THEMES[t].tip : '' }));
  }

  /** Next drill due (spaced repetition: boxes 0..5, due after 2^box days). */
  function nextDrill(profile, skipIds) {
    const now = Date.now();
    const due = profile.drills.filter((d) => d.due <= now && !(skipIds && skipIds.has(d.id)));
    if (!due.length) return null;
    due.sort((a, b) => a.box - b.box || (b.cls === 'blunder') - (a.cls === 'blunder') || a.due - b.due);
    return due[0];
  }

  function gradeDrill(drill, correct) {
    drill.attempts++;
    if (correct) {
      drill.solved++;
      drill.box = Math.min(5, drill.box + 1);
      drill.due = Date.now() + Math.pow(2, drill.box) * 86400000;
    } else {
      drill.box = 0;
      drill.due = Date.now() + 10 * 60000;
    }
  }

  function toPgn(game) {
    const p = new C.Position(game.startFen || C.START_FEN);
    let out = '';
    const d = new Date(game.date);
    const user = 'You', bot = 'Shocker';
    out += `[Event "Shocker Chess"]\n[Site "Local"]\n[Date "${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}"]\n`;
    out += `[White "${game.userColor === C.WHITE ? user : bot}"]\n[Black "${game.userColor === C.WHITE ? bot : user}"]\n[Result "${game.result || '*'}"]\n`;
    if (game.opening) out += `[Opening "${game.opening}"]\n`;
    out += '\n';
    const parts = [];
    for (const uci of game.moves) {
      const m = p.uciToMove(uci);
      if (!m) break;
      if (p.side === C.WHITE) parts.push(p.full + '.');
      parts.push(p.moveToSan(m));
      p.make(m);
    }
    parts.push(game.result || '*');
    let line = '';
    for (const t of parts) {
      if ((line + ' ' + t).length > 80) { out += line.trim() + '\n'; line = ''; }
      line += ' ' + t;
    }
    return out + line.trim() + '\n';
  }

  const api = { START_RATING, MIN_RATING, MAX_RATING, CALIBRATION, adaptiveParams, rawLadderParams, settingForRating, updateAdaptive, resetAdaptive, emptyProfile, normalize, learnFromGame, engineModel, habitAlert, chooseBookMove, botOpeningMove, trapScore, computeStats, deriveStyle, focusAreas, nextDrill, gradeDrill, userScore, toPgn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ShockerProfile = api;
})(typeof self !== 'undefined' ? self : this);
