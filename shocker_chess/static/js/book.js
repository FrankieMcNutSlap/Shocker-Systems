/* Shocker Chess - opening book & opening names. */
(function (root) {
  'use strict';
  const LINES = [
    ['Italian Game', 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3 d7d6 e1g1 e8g8'],
    ['Italian Game: Two Knights', 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d3 f8e7 e1g1 e8g8'],
    ['Ruy Lopez', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8'],
    ['Ruy Lopez: Berlin', 'e2e4 e7e5 g1f3 b8c6 f1b5 g8f6 e1g1 f6e4 d2d4 e4d6 b5c6 d7c6 d4e5 d6f5'],
    ['Scotch Game', 'e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6 d4c6 b7c6 e4e5'],
    ['Petrov Defense', 'e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4 d2d4 d6d5 f1d3'],
    ['Vienna Game', 'e2e4 e7e5 b1c3 g8f6 g2g3 d7d5 e4d5 f6d5 f1g2'],
    ['Sicilian: Najdorf', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 c1e3 e7e5 d4b3'],
    ['Sicilian: Classical', 'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6 b1c3 d7d6 c1g5 e7e6'],
    ['Sicilian: Taimanov', 'e2e4 c7c5 g1f3 e7e6 d2d4 c5d4 f3d4 b8c6 b1c3 d8c7'],
    ['Sicilian: Alapin', 'e2e4 c7c5 c2c3 d7d5 e4d5 d8d5 d2d4 g8f6 g1f3'],
    ['French Defense', 'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 c1g5 f8e7 e4e5 f6d7 g5e7 d8e7'],
    ['French: Advance', 'e2e4 e7e6 d2d4 d7d5 e4e5 c7c5 c2c3 b8c6 g1f3 d8b6'],
    ['Caro-Kann Defense', 'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5 e4g3 f5g6 h2h4 h7h6'],
    ['Scandinavian Defense', 'e2e4 d7d5 e4d5 d8d5 b1c3 d5a5 d2d4 g8f6 g1f3 c8f5'],
    ['Pirc Defense', 'e2e4 d7d6 d2d4 g8f6 b1c3 g7g6 g1f3 f8g7 f1e2 e8g8'],
    ['Queen\'s Gambit Declined', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8 g1f3 h7h6'],
    ['Queen\'s Gambit Accepted', 'd2d4 d7d5 c2c4 d5c4 g1f3 g8f6 e2e3 e7e6 f1c4 c7c5 e1g1 a7a6'],
    ['Slav Defense', 'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4 a2a4 c8f5 e2e3 e7e6'],
    ['King\'s Indian Defense', 'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8 f1e2 e7e5 e1g1 b8c6'],
    ['Grunfeld Defense', 'd2d4 g8f6 c2c4 g7g6 b1c3 d7d5 c4d5 f6d5 e2e4 d5c3 b2c3 f8g7'],
    ['Nimzo-Indian Defense', 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8 f1d3 d7d5 g1f3 c7c5'],
    ['Queen\'s Indian Defense', 'd2d4 g8f6 c2c4 e7e6 g1f3 b7b6 g2g3 c8b7 f1g2 f8e7 e1g1 e8g8'],
    ['London System', 'd2d4 d7d5 c1f4 g8f6 e2e3 e7e6 g1f3 c7c5 c2c3 b8c6 b1d2'],
    ['Dutch Defense', 'd2d4 f7f5 g2g3 g8f6 f1g2 e7e6 g1f3 f8e7 e1g1 e8g8 c2c4 d7d6'],
    ['English Opening', 'c2c4 e7e5 b1c3 g8f6 g2g3 d7d5 c4d5 f6d5 f1g2 d5b6'],
    ['English: Symmetrical', 'c2c4 c7c5 b1c3 b8c6 g2g3 g7g6 f1g2 f8g7 g1f3'],
    ['Reti Opening', 'g1f3 d7d5 g2g3 g8f6 f1g2 e7e6 e1g1 f8e7 d2d3 e8g8'],
  ];
  // Short names for prefixes that are not in the book (for opening identification only)
  const NAMES = [
    ['e2e4', 'King\'s Pawn Opening'], ['d2d4', 'Queen\'s Pawn Opening'], ['c2c4', 'English Opening'],
    ['g1f3', 'Reti Opening'], ['e2e4 e7e5', 'Open Game'], ['e2e4 c7c5', 'Sicilian Defense'],
    ['e2e4 e7e6', 'French Defense'], ['e2e4 c7c6', 'Caro-Kann Defense'], ['e2e4 d7d5', 'Scandinavian Defense'],
    ['e2e4 d7d6', 'Pirc Defense'], ['e2e4 g7g6', 'Modern Defense'], ['e2e4 g8f6', 'Alekhine Defense'],
    ['e2e4 b8c6', 'Nimzowitsch Defense'], ['d2d4 d7d5', 'Closed Game'], ['d2d4 g8f6', 'Indian Defense'],
    ['d2d4 f7f5', 'Dutch Defense'], ['d2d4 d7d5 c2c4', 'Queen\'s Gambit'], ['e2e4 e7e5 g1f3 b8c6', 'King\'s Knight Opening'],
    ['e2e4 e7e5 f2f4', 'King\'s Gambit'], ['e2e4 e7e5 d1h5', 'Wayward Queen Attack'], ['e2e4 e7e5 g1f3 f7f6', 'Damiano Defense'],
    ['e2e4 e7e5 g1f3 d7d6', 'Philidor Defense'], ['b1c3', 'Van Geet Opening'], ['f2f4', 'Bird Opening'],
    ['b2b3', 'Larsen Opening'], ['g2g3', 'King\'s Fianchetto Opening'], ['e2e4 e7e5 b1c3', 'Vienna Game'],
    ['e2e4 e7e5 f1c4', 'Bishop\'s Opening'], ['d2d4 e7e6', 'Horwitz Defense'], ['d2d4 g8f6 c2c4 e7e6', 'Indian Game'],
  ];

  let book = null; // key -> {uci: weight}
  const prefixNames = new Map();

  function build() {
    if (book) return;
    const C = root.ChessCore || (typeof require === 'function' ? require('./chess-core.js') : null);
    book = new Map();
    for (const [name, line] of LINES) {
      const p = new C.Position();
      const moves = line.split(' ');
      for (let i = 0; i < moves.length; i++) {
        const m = p.uciToMove(moves[i]);
        if (!m) throw new Error('Bad book line ' + name + ' at ' + moves[i]);
        const k = p.key();
        if (!book.has(k)) book.set(k, {});
        const e = book.get(k);
        e[moves[i]] = (e[moves[i]] || 0) + 1;
        p.make(m);
        const pre = moves.slice(0, i + 1).join(' ');
        if (!prefixNames.has(pre)) prefixNames.set(pre, name);
      }
    }
    for (const [pre, name] of NAMES) if (!prefixNames.has(pre)) prefixNames.set(pre, name);
  }

  /** Book moves for a position key: [{uci, weight}] */
  function movesFor(key) {
    build();
    const e = book.get(key);
    if (!e) return [];
    return Object.keys(e).map((uci) => ({ uci, weight: e[uci] }));
  }

  /** Best opening name for a sequence of uci moves. */
  function openingName(moves) {
    build();
    let name = 'Unusual Opening';
    for (let i = 1; i <= Math.min(moves.length, 20); i++) {
      const n = prefixNames.get(moves.slice(0, i).join(' '));
      if (n) name = n;
    }
    return name;
  }

  const api = { movesFor, openingName, LINES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ShockerBook = api;
})(typeof self !== 'undefined' ? self : this);
