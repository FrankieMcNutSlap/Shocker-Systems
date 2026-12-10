/*
 * Shocker Chess - coach.
 * Turns two engine evaluations (before and after your move) into a classification,
 * a set of mistake "themes" (the habits we track) and a human explanation.
 */
(function (root) {
  'use strict';
  const C = root.ChessCore || (typeof require === 'function' ? require('./chess-core.js') : null);
  const { WHITE, PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, Position, VALUE } = C;
  const PIECE_NAME = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];

  const THEMES = {
    allowed_mate: { label: 'Allowed mate', tip: 'Before every move, check every check your opponent could give in reply.' },
    missed_mate: { label: 'Missed mate', tip: 'When the enemy king is exposed, look at all checks first - forcing moves before quiet moves.' },
    hung_piece: { label: 'Hung a piece', tip: 'Blunder-check: after choosing a move, ask "what does this square/piece leave undefended?"' },
    ignored_threat: { label: 'Ignored a threat', tip: 'After each opponent move, ask "what does that move threaten?" before making your plan.' },
    missed_win: { label: 'Missed winning material', tip: 'Scan for captures, especially of undefended pieces, every single move.' },
    fork: { label: 'Walked into a fork', tip: 'Watch for knight jumps and queen moves that hit two of your pieces at once - keep pieces defended.' },
    missed_tactic: { label: 'Missed a tactic', tip: 'Look for checks, captures and threats (in that order) for both sides.' },
    king_safety: { label: 'King safety', tip: 'Castle early and avoid pushing the pawns in front of your castled king without a clear reason.' },
    early_queen: { label: 'Early queen sortie', tip: 'Develop knights and bishops before the queen - an early queen gets chased with tempo.' },
    development: { label: 'Slow development', tip: 'In the opening: develop a new piece each move, control the center, castle.' },
    bad_trade: { label: 'Bad trade', tip: 'Count material before you start exchanges: who ends up recapturing last?' },
    endgame: { label: 'Endgame technique', tip: 'In endgames activate your king, push passed pawns and keep your rooks active.' },
    passive: { label: 'Passive move', tip: 'A move that does nothing lets your opponent improve. Look for active, forcing ideas.' },
  };

  function scoreCp(res) {
    if (!res) return 0;
    if (res.mate != null) return res.mate > 0 ? 10000 - res.mate * 10 : -10000 - res.mate * 10;
    return res.score;
  }

  /** Win probability in percent for the side whose score this is. */
  function winPct(cp) {
    const c = Math.max(-1500, Math.min(1500, cp));
    return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
  }

  function moveAccuracy(wpBefore, wpAfter) {
    const drop = Math.max(0, wpBefore - wpAfter);
    return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));
  }

  function fmtEval(cp, mate) {
    if (mate != null) return (mate > 0 ? '#' : '#-') + Math.abs(mate);
    const v = cp / 100;
    return (v > 0 ? '+' : '') + v.toFixed(1);
  }

  function phaseOf(pos, ply) {
    const ph = pos.phase();
    if (ph <= 8) return 'endgame';
    if (ply < 20 && ph >= 20) return 'opening';
    return 'middlegame';
  }

  /** Squares attacked by the piece on sq (pseudo attacks). */
  function attacksFrom(pos, sq) {
    const b = pos.board, p = b[sq], t = p & 7, c = p >> 3, out = [];
    if (t === PAWN) {
      const d = c === WHITE ? -10 : 10;
      for (const s of [sq + d - 1, sq + d + 1]) if (b[s] !== C.OFF) out.push(s);
    } else if (t === KNIGHT || t === KING) {
      for (const d of t === KNIGHT ? C.N_DIRS : C.K_DIRS) if (b[sq + d] !== C.OFF) out.push(sq + d);
    } else {
      const dirs = t === BISHOP ? C.B_DIRS : t === ROOK ? C.R_DIRS : C.K_DIRS;
      for (const d of dirs) {
        let s = sq + d;
        while (b[s] === 0) { out.push(s); s += d; }
        if (b[s] !== C.OFF) out.push(s);
      }
    }
    return out;
  }

  /** Pieces of `color` that the side to move could win right now (SEE > 0). */
  function hangingPieces(pos, color) {
    const res = [];
    const p = pos.clone();
    if (p.side === color) { p.makeNull(); }
    for (const m of p.legalMoves()) {
      if (!(C.mFlags(m) & C.FL_CAP)) continue;
      const v = C.see(p, m);
      if (v > 50) res.push({ sq: C.mTo(m), gain: v, move: m, piece: p.board[C.mTo(m)] & 7 });
    }
    return res;
  }

  function sanLine(fen, ucis, max) {
    const p = new Position(fen);
    const out = [];
    for (const u of (ucis || []).slice(0, max || 6)) {
      const m = p.uciToMove(u);
      if (!m) break;
      let prefix = '';
      if (p.side === WHITE) prefix = p.full + '. ';
      else if (!out.length) prefix = p.full + '... ';
      out.push(prefix + p.moveToSan(m));
      p.make(m);
    }
    return out.join(' ');
  }

  /**
   * Analyse one of the user's moves.
   * fenBefore: position before the move (user to move)
   * uci: the move played
   * before: engine result for fenBefore {best, score, mate, pv}
   * after: engine result for the position after the move (opponent to move)
   * ply: ply index of the move in the game (0-based)
   */
  function analyzeMove({ fenBefore, uci, before, after, ply, history }) {
    const pos = new Position(fenBefore);
    const us = pos.side, them = us ^ 1;
    const m = pos.uciToMove(uci);
    const legal = pos.legalMoves();
    const san = pos.moveToSan(m, legal);
    const bestM = before && before.best ? pos.uciToMove(before.best) : 0;
    const bestSan = bestM ? pos.moveToSan(bestM, legal) : null;
    const phase = phaseOf(pos, ply);

    const cpBefore = scoreCp(before);
    let cpAfter = -scoreCp(after);
    const isBest = before && uci === before.best;
    if (isBest && cpAfter < cpBefore) cpAfter = Math.max(cpAfter, cpBefore - 15); // search noise
    const wpBefore = winPct(cpBefore), wpAfter = winPct(cpAfter);
    const drop = Math.max(0, wpBefore - wpAfter);
    const loss = Math.max(0, Math.min(1000, cpBefore - cpAfter));
    const onlyMove = legal.length === 1;

    let cls;
    if (isBest || onlyMove) cls = 'best';
    else if (after && after.mate != null && after.mate > 0 && !(before && before.mate != null && before.mate < 0)) cls = 'blunder';
    else if (drop >= 15 && loss >= 150) cls = 'blunder';
    else if (drop >= 10 && loss >= 80) cls = 'mistake';
    else if (drop >= 5 && loss >= 40) cls = 'inaccuracy';
    else if (loss <= 15) cls = 'excellent';
    else cls = 'good';

    const themes = [];
    const notes = [];
    const piece = pos.board[C.mFrom(m)] & 7;
    const isCapture = (C.mFlags(m) & C.FL_CAP) !== 0;

    // positions
    const posAfter = new Position(fenBefore);
    posAfter.make(m);
    const fenAfter = posAfter.fen();

    if (cls === 'inaccuracy' || cls === 'mistake' || cls === 'blunder') {
      const threat = after && after.best ? posAfter.uciToMove(after.best) : 0;

      if (after && after.mate != null && after.mate > 0) {
        themes.push('allowed_mate');
        notes.push(`This allows mate in ${after.mate}: ${sanLine(fenAfter, after.pv, after.mate * 2)}.`);
      }
      if (before && before.mate != null && before.mate > 0 && !(after && after.mate != null && after.mate < 0)) {
        themes.push('missed_mate');
        notes.push(`You had a forced mate in ${before.mate} starting with ${bestSan}.`);
      }

      // threats that existed before the move and were left standing
      const hangBefore = hangingPieces(pos, us);
      const hangAfter = hangingPieces(posAfter, us); // posAfter: opponent to move
      if (threat && (C.mFlags(threat) & C.FL_CAP) && !themes.includes('allowed_mate')) {
        const capSq = C.mTo(threat);
        const capVal = C.see(posAfter, threat);
        const capturedType = posAfter.board[capSq] & 7;
        if (capVal >= 100 && capturedType) {
          const wasHanging = hangBefore.some((h) => h.sq === capSq) && C.mFrom(m) !== capSq;
          const where = C.sqName(capSq);
          if (wasHanging) {
            themes.push('ignored_threat');
            notes.push(`Your ${PIECE_NAME[capturedType]} on ${where} was already under attack and you left it there.`);
          } else if (C.mTo(m) === capSq) {
            if (isCapture) {
              themes.push('bad_trade');
              notes.push(`The capture on ${where} loses material: your ${PIECE_NAME[capturedType]} gets taken back with interest.`);
            } else {
              themes.push('hung_piece');
              notes.push(`You moved your ${PIECE_NAME[capturedType]} to ${where}, where it can simply be taken.`);
            }
          } else {
            themes.push('hung_piece');
            notes.push(`This leaves your ${PIECE_NAME[capturedType]} on ${where} undefended - it can be taken.`);
          }
        }
      } else if (!hangAfter.length && hangBefore.length && threat) {
        // fine - threat was addressed
      }

      // fork detection: the opponent's best reply attacks two or more valuable pieces
      if (threat && !themes.includes('allowed_mate')) {
        posAfter.make(threat);
        const to = C.mTo(threat);
        const attacker = posAfter.board[to] & 7;
        const hits = attacksFrom(posAfter, to).filter((s) => {
          const p = posAfter.board[s];
          if (p <= 0 || (p >> 3) !== us) return false;
          const t = p & 7;
          return t === KING || (VALUE[t] > VALUE[attacker] || posAfter.attackers(s, us).length === 0) && t !== PAWN;
        });
        posAfter.unmake();
        if (hits.length >= 2) {
          themes.push('fork');
          const names = hits.map((s) => PIECE_NAME[posAfter.board[s] & 7] + ' on ' + C.sqName(s));
          notes.push(`It allows ${sanLine(fenAfter, [after.best], 1).replace(/^\d+\.+\s*/, '')}, a ${PIECE_NAME[attacker]} fork hitting your ${names.join(' and ')}.`);
        }
      }

      // missed winning material
      if (bestM && (C.mFlags(bestM) & C.FL_CAP) && C.see(pos, bestM) >= 100 && !isCapture) {
        themes.push('missed_win');
        const capType = (C.mFlags(bestM) & C.FL_EP) ? PAWN : pos.board[C.mTo(bestM)] & 7;
        notes.push(`You could have won material with ${bestSan}, taking the ${PIECE_NAME[capType]}.`);
      }

      // king safety
      const kingSq = pos.kings[us];
      const kf = C.sqFile(kingSq);
      const castled = (us === WHITE ? C.sqRank(kingSq) === 0 : C.sqRank(kingSq) === 7) && (kf >= 6 || kf <= 2);
      const mf = C.sqFile(C.mFrom(m));
      if (piece === PAWN && castled && Math.abs(mf - kf) <= 1 && phase !== 'endgame') {
        themes.push('king_safety');
        notes.push('Pushing the pawns in front of your castled king loosens your shelter.');
      } else if (piece === KING && !(C.mFlags(m) & C.FL_CASTLE) && phase !== 'endgame' && (pos.castle & (us === WHITE ? 3 : 12))) {
        themes.push('king_safety');
        notes.push('Moving your king gives up the right to castle and leaves it in the center.');
      }

      // opening principles
      if (phase === 'opening') {
        const homeRank = us === WHITE ? 91 : 21;
        const undeveloped = [1, 2, 5, 6].filter((f) => {
          const p = pos.board[homeRank + f];
          return p > 0 && (p >> 3) === us && ((p & 7) === KNIGHT || (p & 7) === BISHOP);
        }).length;
        if (piece === QUEEN && !isCapture && undeveloped >= 2) {
          themes.push('early_queen');
          notes.push('Bringing the queen out this early, with your minor pieces still at home, lets the opponent gain time by attacking it.');
        } else if (undeveloped >= 3 && piece === PAWN && (mf === 0 || mf === 7 || mf === 1 || mf === 6) && !castled) {
          themes.push('development');
          notes.push('Flank pawn moves in the opening don\'t help develop your pieces.');
        } else if (undeveloped >= 2 && history && piece !== PAWN && piece !== KING) {
          const movedBefore = history.some((h) => h === C.sqName(C.mFrom(m)));
          if (movedBefore) {
            themes.push('development');
            notes.push('Moving the same piece twice in the opening while others are undeveloped costs time.');
          }
        }
      }

      if (phase === 'endgame') themes.push('endgame');

      if (!themes.length || (themes.length === 1 && themes[0] === 'endgame')) {
        if (bestM && loss >= 150) {
          themes.push('missed_tactic');
          notes.push(`There was a stronger idea: ${sanLine(fenBefore, before.pv, 5)}.`);
        } else if (!isCapture && !posAfter.inCheck()) {
          themes.push('passive');
        }
      }
    }

    let headline;
    switch (cls) {
      case 'best': headline = onlyMove ? 'Only move.' : 'Best move!'; break;
      case 'excellent': headline = 'Excellent move.'; break;
      case 'good': headline = 'Good move.'; break;
      case 'inaccuracy': headline = 'Inaccuracy.'; break;
      case 'mistake': headline = 'Mistake.'; break;
      default: headline = 'Blunder!';
    }
    let text = headline;
    if (notes.length) text += ' ' + notes.join(' ');
    if (['inaccuracy', 'mistake', 'blunder'].includes(cls) && bestSan) {
      text += ` Better was ${bestSan} (${fmtEval(cpBefore, before && before.mate)}).`;
    }
    const tip = themes.length && THEMES[themes[0]] ? THEMES[themes[0]].tip : null;

    return {
      ply, uci, san, fenBefore, fenAfter,
      best: before && before.best, bestSan,
      pv: before ? before.pv : [], threatPv: after ? after.pv : [],
      cpBefore, cpAfter, loss, drop: Math.round(drop * 10) / 10,
      accuracy: Math.round(moveAccuracy(wpBefore, wpAfter) * 10) / 10,
      cls, themes, phase, text, tip, piece,
    };
  }

  const CLASS_INFO = {
    best: { icon: '★', label: 'Best', css: 'c-best' },
    excellent: { icon: '✓', label: 'Excellent', css: 'c-good' },
    good: { icon: '✓', label: 'Good', css: 'c-good' },
    inaccuracy: { icon: '?!', label: 'Inaccuracy', css: 'c-inacc' },
    mistake: { icon: '?', label: 'Mistake', css: 'c-mistake' },
    blunder: { icon: '??', label: 'Blunder', css: 'c-blunder' },
  };

  const api = { analyzeMove, scoreCp, winPct, moveAccuracy, fmtEval, sanLine, hangingPieces, THEMES, CLASS_INFO, phaseOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ShockerCoach = api;
})(typeof self !== 'undefined' ? self : this);
