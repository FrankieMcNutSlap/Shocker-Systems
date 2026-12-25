/*
 * Shocker Chess - Learn: beginner lessons, a gentle practice bot, and plain-language move explanations.
 * Everything here is written for someone who has never played chess before.
 */
(function (root) {
  'use strict';
  const C = root.ChessCore || (typeof require === 'function' ? require('./chess-core.js') : null);
  const Coach = root.ShockerCoach || (typeof require === 'function' ? require('./coach.js') : null);
  const { WHITE, PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, Position } = C;

  const NAME = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
  const POINTS = [0, 1, 3, 3, 5, 9, 0];
  const worth = (t) => (POINTS[t] ? ` (worth ${POINTS[t]} point${POINTS[t] > 1 ? 's' : ''})` : '');

  // ------------------------------------------------------------------ lessons
  // A step is read-only (no fen) or an exercise on a position. Goals:
  //   any   - any legal move           moves - one of `ok` (a prefix match allows any promotion piece)
  //   check - a move that gives check   mate  - checkmate in one        safe - leave nothing en prise
  // `wrong` explains a tempting wrong move (by uci) or, as `wrong.other`, any other wrong move.
  const LESSONS = [
    {
      id: 'goal', title: 'The goal of chess',
      steps: [
        { text: 'Chess is played on a board of 64 squares by two players: White and Black. White always moves first, then you take turns, one move each.\n\nEach side has 16 pieces: 8 pawns, 2 rooks, 2 knights, 2 bishops, a queen and a king.\n\nYou win by **checkmate**: attacking the other king so that it has no way to escape. Kings are never actually captured - the game ends the moment one is trapped.' },
        { text: 'This is how every game starts. You are White, at the bottom.\n\nClick a piece to see the squares it can move to (they get a dot), then click one of those squares. You can also drag the piece.', task: 'Make any first move.', fen: C.START_FEN, goal: 'any', success: 'That\'s your first chess move! Now let\'s learn how each piece moves.' },
      ],
    },
    {
      id: 'pawn', title: 'The pawn',
      steps: [
        { text: 'Pawns are the little soldiers in front. A pawn moves **straight forward one square**. On its very first move it may go **two squares**.\n\nPawns never move backward.', task: 'Move the pawn two squares forward.', fen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', goal: 'moves', ok: ['e2e4'], hint: 'e2', wrong: { e2e3: 'One square is allowed too, but from its starting square a pawn may jump two. Try two!' }, success: 'Two squares on its first move - only pawns that haven\'t moved yet can do that.' },
        { text: 'A pawn **captures diagonally**: one square forward to the left or right. It can\'t capture straight ahead, so a piece directly in front of it blocks it.', task: 'Your pawn is blocked. Capture the black knight!', fen: '4k3/8/8/3pn3/3P4/8/8/4K3 w - - 0 1', goal: 'moves', ok: ['d4e5'], hint: 'd4', success: 'Pawns capture diagonally. You just won a knight worth 3 points with a pawn worth 1.' },
        { text: 'When a pawn reaches the far side of the board it **promotes**: it turns into a queen, rook, bishop or knight. Almost always pick a queen, the strongest piece.', task: 'Promote your pawn.', fen: '7k/1P6/8/8/8/8/8/4K3 w - - 0 1', goal: 'moves', ok: ['b7b8'], hint: 'b7', success: 'A brand new piece! Pushing a pawn all the way is a common way to win endgames.' },
      ],
    },
    {
      id: 'rook', title: 'The rook',
      steps: [
        { text: 'The rook moves in **straight lines**: up, down, left or right, as many squares as it likes. It can\'t jump over pieces.\n\nA rook is worth **5 points**.', task: 'Capture the black knight with your rook.', fen: 'k7/2n5/8/8/8/8/2R4p/4K3 w - - 0 1', goal: 'moves', ok: ['c2c7'], hint: 'c2', wrong: { c2h2: 'You can take the pawn, but it\'s worth only 1 point. The knight is worth 3 - grab the bigger prize!' }, success: 'Rooks are powerful along open lines.' },
      ],
    },
    {
      id: 'bishop', title: 'The bishop',
      steps: [
        { text: 'The bishop moves **diagonally**, as many squares as it likes. Because it only moves diagonally, a bishop stays on the same square color the whole game.\n\nA bishop is worth **3 points**.', task: 'Capture the black rook with your bishop.', fen: 'k7/8/7r/8/8/8/8/2B1K3 w - - 0 1', goal: 'moves', ok: ['c1h6'], hint: 'c1', success: 'You won a rook (5 points) with a bishop. Long diagonals are a bishop\'s best friend.' },
      ],
    },
    {
      id: 'queen', title: 'The queen',
      steps: [
        { text: 'The queen moves like a rook **and** a bishop together: any number of squares in a straight line or diagonally. She is the strongest piece, worth **9 points** - so be careful with her!', task: 'Capture the knight with your queen.', fen: 'k7/8/8/8/6n1/8/8/3QK3 w - - 0 1', goal: 'moves', ok: ['d1g4'], hint: 'd1', success: 'A diagonal capture.' },
        { task: 'Now capture the rook - straight up the board.', fen: 'k7/8/8/3r4/8/8/8/3QK3 w - - 0 1', goal: 'moves', ok: ['d1d5'], hint: 'd1', success: 'And a straight-line capture. The queen can do both.' },
      ],
    },
    {
      id: 'knight', title: 'The knight',
      steps: [
        { text: 'The knight (the horse) moves in an **L shape**: two squares in one direction, then one square to the side. It is the only piece that can **jump over** other pieces.\n\nA knight is worth **3 points**.', task: 'Jump over your pawns and capture the rook.', fen: 'k7/8/8/8/8/2r5/PPP5/1N2K3 w - - 0 1', goal: 'moves', ok: ['b1c3'], hint: 'b1', success: 'Knights hop over anything in the way. Tricky pieces - watch them closely when your opponent has one.' },
      ],
    },
    {
      id: 'king', title: 'The king',
      steps: [
        { text: 'The king moves **one square in any direction**. He is the most important piece: if he is trapped, the game is over. So keep him safe.', task: 'Capture the pawn with your king.', fen: 'k7/8/8/4p3/4K3/8/8/8 w - - 0 1', goal: 'moves', ok: ['e4e5'], hint: 'e4', success: 'The king can capture too - but only pieces that nobody is protecting.' },
        { text: 'A king may **never move onto a square that is attacked**. Click your king: there are no dots on the squares the black rook controls.', task: 'Make any king move.', fen: 'k7/8/8/8/3r4/8/8/4K3 w - - 0 1', goal: 'any', hint: 'e1', success: 'The board stops illegal moves for you, so you can\'t accidentally walk into an attack.' },
      ],
    },
    {
      id: 'values', title: 'Piece values and free pieces',
      steps: [
        { text: 'Pieces are worth points, so you can tell whether a trade is good:\n\n**Pawn 1 · Knight 3 · Bishop 3 · Rook 5 · Queen 9** (the king is priceless).\n\nA piece is **protected** when one of your pieces could capture back if it were taken. Taking an unprotected piece wins it for free. Taking a protected piece can cost you yours.', task: 'Two black pieces can be captured. Take the one that is free.', fen: 'k7/2p1p2r/3n4/8/8/3Q4/8/4K3 w - - 0 1', goal: 'moves', ok: ['d3h7'], hint: 'd3', wrong: { d3d6: 'Careful! The knight is protected by two pawns. If your queen takes it, a pawn takes your queen: you\'d give 9 points for 3. Look for the piece nobody protects.' }, success: 'A free rook! Before every capture ask: "can they take back?"' },
      ],
    },
    {
      id: 'check', title: 'Check',
      steps: [
        { text: 'When a piece attacks the enemy king, that is **check**. A king in check must get out of it right away.', task: 'Put the black king in check with your rook.', fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', goal: 'check', hint: 'a1', success: 'Check! Your rook attacks the king along the top row.' },
        { text: 'There are three ways out of check:\n\n1. **Move** the king to a safe square\n2. **Block** the attack with another piece\n3. **Capture** the attacking piece\n\nCapturing is often best, if it\'s safe.', task: 'You are in check. Get out of it the best way.', fen: 'k7/8/8/8/8/8/4r3/4K3 w - - 0 1', goal: 'moves', ok: ['e1e2'], hint: 'e1', wrong: { other: 'That does escape the check - but the rook right next to your king is unprotected. Your king could simply capture it! Try again.' }, success: 'You escaped check and won a rook.' },
      ],
    },
    {
      id: 'mate', title: 'Checkmate',
      steps: [
        { text: '**Checkmate** is a check the king can\'t escape: he can\'t move to safety, nothing can block, and the attacker can\'t be captured. Checkmate wins the game.\n\nA common one: the king is stuck behind his own pawns on the back row.', task: 'Checkmate in one move.', fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', goal: 'mate', hint: 'a1', success: 'Checkmate! The king\'s own pawns block his escape. This is called a "back-rank mate".' },
        { text: 'Your queen and king work together: the king can protect the queen right next to the enemy king.', task: 'Checkmate in one move.', fen: 'k7/7Q/1K6/8/8/8/8/8 w - - 0 1', goal: 'mate', hint: 'h7', success: 'The queen is protected by your king, so the black king can\'t capture her. Checkmate!\n\nOne warning: if the other side is **not** in check but has **no legal move**, that\'s **stalemate** - a draw. When you\'re winning, make sure you leave the enemy king a move until you can checkmate.' },
        { text: 'This position comes from a famous trap. Black just made a mistake.', task: 'Checkmate in one move.', fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', goal: 'mate', hint: 'h5', success: 'This is the "Scholar\'s Mate". The f7 pawn is protected only by the king, so the queen, backed up by the bishop, takes it with checkmate. Watch out for this one when you play Black!' },
      ],
    },
    {
      id: 'castle', title: 'Castling',
      steps: [
        { text: '**Castling** is a special move that tucks your king safely into the corner and brings your rook into the game, all in one move.\n\nTo castle, move the king **two squares** toward a rook; the rook jumps over to the king\'s other side. You may only castle if the king and that rook haven\'t moved yet, no pieces are between them, and the king isn\'t in check and doesn\'t pass through an attacked square.', task: 'Castle: move your king two squares to the right.', fen: '4k3/8/8/8/8/8/5PPP/4K2R w K - 0 1', goal: 'moves', ok: ['e1g1'], hint: 'e1', success: 'Your king is safe behind his pawns, and the rook is ready to join the fight. Try to castle early in every game.' },
      ],
    },
    {
      id: 'opening', title: 'How to start a game',
      steps: [
        { text: 'Three simple rules for the first moves:\n\n1. **Take the center** with a pawn (the middle squares are the most important).\n2. **Bring out your knights and bishops** - one new piece each move.\n3. **Castle** to keep your king safe.\n\nAnd don\'t bring your queen out too early: the opponent chases her and gains time.', task: 'Play a good first move.', fen: C.START_FEN, goal: 'moves', ok: ['e2e4', 'd2d4', 'g1f3', 'b1c3', 'c2c4'], hint: 'e2', wrong: { other: 'That\'s legal, but it doesn\'t help much. Try moving a middle pawn two squares (in front of the king or queen), or bring out a knight.' }, success: 'A great start. Everyone from beginners to world champions opens like this.' },
        { text: 'Both sides have put a pawn in the center.', task: 'Bring out a new piece.', fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2', goal: 'moves', ok: ['g1f3', 'b1c3', 'f1c4', 'f1b5'], hint: 'g1', wrong: { d1h5: 'Bringing the queen out this early lets Black attack her with gain of time. Develop a knight or bishop first.', d1f3: 'Bringing the queen out this early lets Black attack her with gain of time. Develop a knight or bishop first.', d1g4: 'Bringing the queen out this early lets Black attack her with gain of time. Develop a knight or bishop first.', other: 'Try developing a knight or a bishop - pieces that are still on their starting squares.' }, success: 'Developing pieces gets your army into the game.' },
        { text: 'Your knight and bishop are out, and the squares between your king and rook are empty.', task: 'Now keep your king safe.', fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', goal: 'moves', ok: ['e1g1'], hint: 'e1', wrong: { other: 'There\'s a special move that puts your king in safety. Move the king two squares toward the rook.' }, success: 'Center, develop, castle - you know how to start a game!' },
      ],
    },
    {
      id: 'safety', title: 'Look before you move',
      steps: [
        { text: 'Most games between beginners are decided by pieces left **unprotected**. Before every move, ask yourself:\n\n1. **What did my opponent\'s last move attack?**\n2. **Can I capture something for free?**\n3. **After my move, is the piece I moved safe?**', task: 'Your knight is attacked by a pawn. Move it to a safe square.', fen: '4k3/8/8/3p4/4N3/8/8/4K3 w - - 0 1', goal: 'safe', hint: 'e4', success: 'Safe! Noticing what is attacked saves pieces in every game.' },
        { task: 'Your opponent just made a big mistake. Punish it!', fen: '4k3/8/8/4q3/8/5N2/8/4K3 w - - 0 1', goal: 'moves', ok: ['f3e5'], hint: 'f3', wrong: { other: 'You\'re in check from the queen - but nothing protects her. Can one of your pieces capture her?' }, success: 'You won the queen! Always check whether a piece that attacks you can simply be taken.' },
      ],
    },
    {
      id: 'fork', title: 'Your first tactic: the fork',
      steps: [
        { text: 'A **fork** is one piece attacking two enemy pieces at once. The opponent can only save one of them.\n\nKnights are great at forks because of their L-shaped jump.', task: 'Find the knight move that attacks the king and the rook at the same time.', fen: 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', goal: 'moves', ok: ['b5c7'], hint: 'b5', success: 'Check and an attack on the rook! Black must move the king, and next move you take the rook.' },
      ],
    },
  ];

  /** Checks an exercise move. Returns {ok, msg}. */
  function checkStep(step, uci) {
    const pos = new Position(step.fen);
    const m = pos.uciToMove(uci);
    if (!m) return { ok: false, msg: 'That move isn\'t allowed here.' };
    const us = pos.side;
    let ok = false;
    if (step.goal === 'any') ok = true;
    else if (step.goal === 'moves') ok = step.ok.some((u) => uci.startsWith(u));
    else {
      pos.make(m);
      if (step.goal === 'check') ok = pos.inCheck();
      else if (step.goal === 'mate') ok = pos.inCheck() && pos.legalMoves().length === 0;
      else if (step.goal === 'safe') ok = !Coach.hangingPieces(pos, us).length;
    }
    if (ok) return { ok: true, msg: step.success || 'Correct!' };
    const w = step.wrong || {};
    let msg = w[uci] || w[uci.slice(0, 4)] || w.other;
    if (!msg) {
      if (step.goal === 'mate') msg = isCheckAfter(step.fen, uci) ? 'That\'s check, but the king can still escape. Look for a check that leaves no way out.' : 'Not checkmate yet. Look for a move that attacks the king where he can\'t escape.';
      else if (step.goal === 'check') msg = 'That doesn\'t attack the king. Which line leads to the black king?';
      else if (step.goal === 'safe') msg = 'That square is still attacked. Find a square no black piece can reach.';
      else msg = 'Not quite. Try again - use the hint if you\'re stuck.';
    }
    return { ok: false, msg };
  }
  function isCheckAfter(fen, uci) { const p = new Position(fen); p.make(p.uciToMove(uci)); return p.inCheck(); }

  // ------------------------------------------------------------------ beginner bot
  // Brand-new players move almost at random, sometimes spot a free capture, rarely see mates.
  const BUDDIES = {
    buddy50: { rating: 50, name: 'Beginner buddy', mate: 0.85, take: 0.85, save: 0.65, avoidHang: 0.67, kingWeight: 0.3, devWeight: 1.25 },
    buddy250: { rating: 250, name: 'Learning buddy', mate: 0.95, take: 0.95, save: 0.85, avoidHang: 0.9, kingWeight: 0.4, devWeight: 3 },
    // the engine's weakest calibrated setting; the move picker below is only a stand-in where no engine runs
    buddy400: { rating: 400, name: 'Improving buddy', engineSetting: 100, mate: 1, take: 1, save: 0.9, avoidHang: 0.95, kingWeight: 0.5, devWeight: 3 },
  };

  function pick(list, rnd) { return list[Math.floor(rnd() * list.length)]; }
  function hangValue(pos, color) { return Coach.hangingPieces(pos, color).reduce((s, h) => s + h.gain, 0); }

  /** A move for the practice bot. `rnd` defaults to Math.random. */
  function beginnerMove(pos, cfg, rnd) {
    rnd = rnd || Math.random;
    const us = pos.side;
    const legal = pos.legalMoves();
    if (!legal.length) return null;
    const after = (m) => { const p = pos.clone(); p.make(m); return p; };
    if (rnd() < cfg.mate) {
      const mates = legal.filter((m) => { const p = after(m); return p.inCheck() && !p.legalMoves().length; });
      if (mates.length) return pos.moveToUci(pick(mates, rnd));
    }
    if (rnd() < cfg.take) {
      const wins = legal.filter((m) => (C.mFlags(m) & C.FL_CAP) && C.see(pos, m) >= 100);
      if (wins.length) {
        const best = Math.max(...wins.map((m) => C.see(pos, m)));
        return pos.moveToUci(pick(wins.filter((m) => C.see(pos, m) === best), rnd));
      }
    }
    if (rnd() < cfg.save) {
      const now = hangValue(pos, us);
      if (now > 0) {
        const savers = legal.filter((m) => hangValue(after(m), us) < now);
        if (savers.length) return pos.moveToUci(pick(savers, rnd));
      }
    }
    let pool = legal;
    if (rnd() < cfg.avoidHang) {
      const safe = legal.filter((m) => !Coach.hangingPieces(after(m), us).some((h) => h.sq === C.mTo(m)));
      if (safe.length) pool = safe;
    }
    // weighted random: king walks are less likely, captures a little more likely, stronger buddies develop
    const opening = pos.full <= 10, home = us === WHITE ? 0 : 7;
    const w = pool.map((m) => {
      const t = pos.board[C.mFrom(m)] & 7;
      let x = (t === KING && !(C.mFlags(m) & C.FL_CASTLE) ? cfg.kingWeight : 1) * ((C.mFlags(m) & C.FL_CAP) ? 1.5 : 1);
      if (opening && cfg.devWeight > 1 && (((t === KNIGHT || t === BISHOP) && C.sqRank(C.mFrom(m)) === home) || (t === PAWN && ['d', 'e'].includes(C.sqName(C.mFrom(m))[0])) || (C.mFlags(m) & C.FL_CASTLE))) x *= cfg.devWeight;
      return x;
    });
    let r = rnd() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) { r -= w[i]; if (r <= 0) return pos.moveToUci(pool[i]); }
    return pos.moveToUci(pool[pool.length - 1]);
  }

  // ------------------------------------------------------------------ plain-language explanations
  const sq = (s) => C.sqName(s);

  /** What a move does, in plain words (facts, not judgement). */
  function moveFacts(fenBefore, uci) {
    const pos = new Position(fenBefore);
    const us = pos.side, them = us ^ 1;
    const m = pos.uciToMove(uci);
    const from = C.mFrom(m), to = C.mTo(m), fl = C.mFlags(m);
    const t = pos.board[from] & 7;
    const captured = (fl & C.FL_EP) ? PAWN : (pos.board[to] & 7);
    const hangBefore = Coach.hangingPieces(pos, us);
    const freeBefore = Coach.hangingPieces(pos, them).filter((h) => h.gain >= 100); // what we could have won
    const p = pos.clone(); p.make(m);
    const hangAfter = Coach.hangingPieces(p, us);
    const f = {
      piece: t, from, to, captured, castle: !!(fl & C.FL_CASTLE), promo: C.mPromo(m),
      check: p.inCheck(), mate: p.inCheck() && !p.legalMoves().length, stalemate: !p.inCheck() && !p.legalMoves().length,
      movedHangs: hangAfter.find((h) => h.sq === to) || null,
      otherHangs: hangAfter.filter((h) => h.sq !== to).sort((a, b) => b.gain - a.gain)[0] || null,
      saved: hangBefore.filter((h) => !hangAfter.some((x) => x.sq === h.sq || (h.sq === from && x.sq === to))).sort((a, b) => b.gain - a.gain)[0] || null,
      missedFree: captured ? null : freeBefore.sort((a, b) => b.gain - a.gain)[0] || null,
      attacks: null, develops: false, center: false,
    };
    // a new attack on a valuable or unprotected enemy piece
    if (!f.mate) {
      const before = new Set(Coach.hangingPieces(pos.clone(), them).map((h) => h.sq));
      const q = p.clone(); q.makeNull();
      const threats = Coach.hangingPieces(q, them).filter((h) => !before.has(h.sq) && h.sq !== to);
      if (threats.length) f.attacks = threats.sort((a, b) => b.gain - a.gain)[0];
    }
    const homeRank = us === WHITE ? 0 : 7;
    f.develops = (t === KNIGHT || t === BISHOP) && C.sqRank(from) === homeRank;
    f.center = t === PAWN && ['d4', 'e4', 'd5', 'e5'].includes(sq(to));
    return f;
  }

  const HEAD = {
    best: ['Great move!', 'Excellent!', 'Very good!'], excellent: ['Very good move.', 'Nice move.'], good: ['Good move.', 'Fine move.'],
    inaccuracy: ['Not bad, but there was something better.'], mistake: ['Careful - that\'s a mistake.'], blunder: ['Oops - that\'s a big mistake.'],
  };

  /**
   * A beginner-friendly comment on the player's move. `a` is the coach's analysis (Coach.analyzeMove).
   * Returns {head, text, better} - `better` is set when there was a clearly better move to show.
   */
  function explainMove(a, ply) {
    const f = moveFacts(a.fenBefore, a.uci);
    const bad = ['inaccuracy', 'mistake', 'blunder'].includes(a.cls);
    const head = HEAD[a.cls][(ply || 0) % HEAD[a.cls].length];
    const why = [];
    const pn = NAME[f.piece];
    if (f.mate) return { head: 'Checkmate - you win!', text: `Your ${pn} attacks the king and he has no escape. Well played!`, better: null };
    if (f.stalemate) why.push('Oh no - your opponent has no legal moves but is not in check. That\'s stalemate: a draw. When you\'re ahead, leave the enemy king a square to move to until you can checkmate.');
    if (f.castle) why.push('You castled: your king is tucked away safely and your rook joins the game.');
    if (f.promo) why.push(`Your pawn reached the end of the board and became a ${NAME[f.promo]}!`);
    if (f.captured) {
      if (f.movedHangs && !bad) why.push(`You traded: you took a ${NAME[f.captured]}${worth(f.captured)} and they can take your ${pn} back - a fair exchange.`);
      else if (f.movedHangs) why.push(`You took a ${NAME[f.captured]}${worth(f.captured)}, but they can take your ${pn}${worth(f.piece)} back, so you lose more than you win.`);
      else why.push(`You captured a ${NAME[f.captured]}${worth(f.captured)} and your ${pn} is safe on ${sq(f.to)}.`);
    }
    if (f.check && !f.captured) why.push('Check! Their king is attacked and must get out of the way.');
    if (f.saved && !bad) why.push(`Your ${NAME[f.saved.piece]} on ${sq(f.saved.sq === f.from ? f.to : f.saved.sq)} was under attack, and now it's safe.`);
    if (!f.captured && !bad) {
      if (f.develops) why.push(`You brought your ${pn} out from its starting square - getting pieces into the game early is exactly right.`);
      else if (f.center) why.push('Your pawn takes space in the center, the most important part of the board.');
    }
    if (f.attacks && !bad) why.push(`Your ${pn} now attacks their ${NAME[f.attacks.piece]} on ${sq(f.attacks.sq)}.`);
    // what went wrong, in plain words
    if (bad) {
      if (a.themes.includes('allowed_mate')) why.push('This lets your opponent checkmate you. Before each move, look at every check they could give next.');
      else if (f.movedHangs && !f.captured) why.push(`Your ${pn} on ${sq(f.to)} can be captured${f.movedHangs.piece ? '' : ''} and you can't win it back.`);
      else if (f.otherHangs) why.push(`This leaves your ${NAME[f.otherHangs.piece]} on ${sq(f.otherHangs.sq)} unprotected - they can take it.`);
      if (f.missedFree) why.push(`You could have captured their ${NAME[f.missedFree.piece]} on ${sq(f.missedFree.sq)} for free.`);
      else if (a.themes.includes('missed_mate')) why.push('You had a checkmate available!');
      else if (a.themes.includes('fork')) why.push('This lets them attack two of your pieces at once (a fork).');
      else if (a.themes.includes('early_queen')) why.push('Bringing the queen out so early lets them chase her and develop with tempo.');
      else if (a.themes.includes('king_safety')) why.push('This weakens the protection around your king.');
      if (why.length === (f.captured ? 1 : 0) && a.cls !== 'inaccuracy') why.push('Your opponent gets a strong reply.');
    } else if (!why.length) {
      why.push(a.cls === 'best' ? 'That\'s the move a strong player would choose here.' : 'A solid, sensible move.');
    }
    let better = null;
    if (bad && a.bestSan && a.best && a.best !== a.uci) {
      const bf = moveFacts(a.fenBefore, a.best);
      let reason = '';
      if (bf.mate) reason = ' - it\'s checkmate';
      else if (bf.captured && !bf.movedHangs) reason = `, winning a ${NAME[bf.captured]}`;
      else if (bf.saved) reason = `, saving your ${NAME[bf.saved.piece]}`;
      else if (bf.check) reason = ', with check';
      else if (bf.castle) reason = ', castling to safety';
      else if (bf.develops) reason = `, bringing out your ${NAME[bf.piece]}`;
      better = `A better move was ${a.bestSan}${reason}.`;
    }
    return { head, text: why.join(' '), better };
  }

  /**
   * After the bot's move (player to move): one heads-up worth knowing, or null.
   */
  function headsUp(fenBefore, uci) {
    const pos = new Position(fenBefore);
    const m = pos.uciToMove(uci);
    const from = C.mFrom(m), to = C.mTo(m);
    const t = pos.board[from] & 7;
    const capT = (C.mFlags(m) & C.FL_EP) ? PAWN : (pos.board[to] & 7);
    pos.make(m);
    const me = pos.side, bot = me ^ 1;
    const legal = pos.legalMoves();
    if (!legal.length) return null;
    const mates = legal.filter((x) => { const p = pos.clone(); p.make(x); return p.inCheck() && !p.legalMoves().length; });
    if (mates.length) return { kind: 'chance', text: 'You can checkmate in one move! Look carefully at every check you can give.' };
    if (pos.inCheck()) return { kind: 'warn', text: `Check! Their ${NAME[t]} attacks your king. Get out of check: move the king, block, or capture the attacker.` };
    const free = Coach.hangingPieces(pos, bot).filter((h) => h.gain >= 100).sort((a, b) => b.gain - a.gain)[0];
    const threat = Coach.hangingPieces(pos, me).sort((a, b) => b.gain - a.gain)[0];
    const took = capT ? `They took your ${NAME[capT]}. ` : '';
    if (threat && (!free || threat.gain >= free.gain)) return { kind: 'warn', text: `${took}Watch out: your ${NAME[threat.piece]} on ${sq(threat.sq)} is under attack and not protected well enough.` };
    if (free) return { kind: 'chance', text: `${took}Their ${NAME[free.piece]} on ${sq(free.sq)} isn't protected. Can you capture it?` };
    return took ? { kind: 'info', text: took.trim() } : null;
  }

  const api = { LESSONS, BUDDIES, checkStep, beginnerMove, moveFacts, explainMove, headsUp, NAME, POINTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ShockerLearn = api;
})(typeof self !== 'undefined' ? self : this);
