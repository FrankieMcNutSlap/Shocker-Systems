/*
 * Shocker Chess - core rules engine.
 * 10x12 mailbox board, legal move generation, make/unmake, FEN, SAN, Zobrist hashing.
 * Works in the browser (global ChessCore), in Web Workers (importScripts) and in Node (require).
 */
(function (root) {
  'use strict';

  const WHITE = 0, BLACK = 1;
  const PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
  const OFF = -1;
  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  const FL_CAP = 1, FL_EP = 2, FL_CASTLE = 4, FL_DOUBLE = 8;

  const N_DIRS = [-21, -19, -12, -8, 8, 12, 19, 21];
  const B_DIRS = [-11, -9, 9, 11];
  const R_DIRS = [-10, -1, 1, 10];
  const K_DIRS = [-11, -10, -9, -1, 1, 9, 10, 11];

  // index 0 = a8 ... 63 = h1
  const MB64 = new Int32Array(64);
  const SQ64 = new Int32Array(120).fill(-1);
  for (let i = 0; i < 64; i++) {
    MB64[i] = 21 + (i % 8) + ((i / 8) | 0) * 10;
    SQ64[MB64[i]] = i;
  }

  const sqFile = (sq) => (sq % 10) - 1;
  const sqRank = (sq) => 9 - ((sq / 10) | 0); // 0 = rank 1
  const makeSq = (file, rank) => 21 + file + (7 - rank) * 10;
  const sqName = (sq) => 'abcdefgh'[sqFile(sq)] + (sqRank(sq) + 1);
  const parseSq = (s) => makeSq(s.charCodeAt(0) - 97, s.charCodeAt(1) - 49);

  const PIECE_CHARS = ' PNBRQK';
  const pieceChar = (p) => {
    const ch = PIECE_CHARS[p & 7];
    return (p >> 3) === BLACK ? ch.toLowerCase() : ch;
  };

  const mkMove = (from, to, promo, flags) => from | (to << 7) | (promo << 14) | (flags << 17);
  const mFrom = (m) => m & 127;
  const mTo = (m) => (m >> 7) & 127;
  const mPromo = (m) => (m >> 14) & 7;
  const mFlags = (m) => m >>> 17;

  // castle rights: 1 = K, 2 = Q, 4 = k, 8 = q
  const CASTLE_MASK = new Int32Array(120).fill(15);
  CASTLE_MASK[95] = 15 & ~3;
  CASTLE_MASK[98] = 15 & ~1;
  CASTLE_MASK[91] = 15 & ~2;
  CASTLE_MASK[25] = 15 & ~12;
  CASTLE_MASK[28] = 15 & ~4;
  CASTLE_MASK[21] = 15 & ~8;

  // Deterministic Zobrist keys (same in every thread).
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return (t ^ (t >>> 14)) | 0;
    };
  }
  const rnd = mulberry32(0x5eed1234);
  const Z_LO = new Int32Array(16 * 120), Z_HI = new Int32Array(16 * 120);
  for (let i = 0; i < Z_LO.length; i++) { Z_LO[i] = rnd(); Z_HI[i] = rnd(); }
  const Z_SIDE_LO = rnd(), Z_SIDE_HI = rnd();
  const Z_CASTLE_LO = new Int32Array(16), Z_CASTLE_HI = new Int32Array(16);
  for (let i = 0; i < 16; i++) { Z_CASTLE_LO[i] = rnd(); Z_CASTLE_HI[i] = rnd(); }
  const Z_EP_LO = new Int32Array(120), Z_EP_HI = new Int32Array(120);
  for (let i = 0; i < 120; i++) { Z_EP_LO[i] = rnd(); Z_EP_HI[i] = rnd(); }

  const STACK = 4096;

  class Position {
    constructor(fen) {
      this.board = new Int8Array(120);
      this.kings = new Int32Array(2);
      this.uMove = new Int32Array(STACK);
      this.uCap = new Int32Array(STACK);
      this.uPc = new Int8Array(STACK); // moved piece, for incremental evaluators
      this.uCastle = new Int32Array(STACK);
      this.uEp = new Int32Array(STACK);
      this.uHalf = new Int32Array(STACK);
      this.uLo = new Int32Array(STACK);
      this.uHi = new Int32Array(STACK);
      this.load(fen || START_FEN);
    }

    load(fen) {
      const parts = fen.trim().split(/\s+/);
      const b = this.board;
      b.fill(OFF);
      for (let i = 0; i < 64; i++) b[MB64[i]] = 0;
      const rows = parts[0].split('/');
      if (rows.length !== 8) throw new Error('Bad FEN: ' + fen);
      for (let r = 0; r < 8; r++) {
        let f = 0;
        for (const ch of rows[r]) {
          if (ch >= '1' && ch <= '8') { f += ch.charCodeAt(0) - 48; continue; }
          const t = PIECE_CHARS.indexOf(ch.toUpperCase());
          if (t <= 0) throw new Error('Bad FEN piece: ' + ch);
          const c = ch === ch.toUpperCase() ? WHITE : BLACK;
          const sq = 21 + f + r * 10;
          b[sq] = t | (c << 3);
          if (t === KING) this.kings[c] = sq;
          f++;
        }
      }
      this.side = (parts[1] || 'w') === 'b' ? BLACK : WHITE;
      const cs = parts[2] || '-';
      this.castle = (cs.includes('K') ? 1 : 0) | (cs.includes('Q') ? 2 : 0) | (cs.includes('k') ? 4 : 0) | (cs.includes('q') ? 8 : 0);
      // sanity-check castling rights against piece placement
      if (b[95] !== KING) this.castle &= ~3;
      if (b[98] !== ROOK) this.castle &= ~1;
      if (b[91] !== ROOK) this.castle &= ~2;
      if (b[25] !== (KING | 8)) this.castle &= ~12;
      if (b[28] !== (ROOK | 8)) this.castle &= ~4;
      if (b[21] !== (ROOK | 8)) this.castle &= ~8;
      this.ep = parts[3] && parts[3] !== '-' ? parseSq(parts[3]) : 0;
      this.count = 0;
      for (let i = 0; i < 64; i++) { const p = b[MB64[i]]; if (p > 0 && (p & 7) !== KING) this.count++; }
      this.half = parseInt(parts[4] || '0', 10) || 0;
      this.full = parseInt(parts[5] || '1', 10) || 1;
      this.sp = 0;
      this.computeHash();
      return this;
    }

    computeHash() {
      let lo = 0, hi = 0;
      for (let i = 0; i < 64; i++) {
        const sq = MB64[i], p = this.board[sq];
        if (p > 0) { lo ^= Z_LO[p * 120 + sq]; hi ^= Z_HI[p * 120 + sq]; }
      }
      if (this.side === BLACK) { lo ^= Z_SIDE_LO; hi ^= Z_SIDE_HI; }
      lo ^= Z_CASTLE_LO[this.castle]; hi ^= Z_CASTLE_HI[this.castle];
      if (this.ep) { lo ^= Z_EP_LO[this.ep]; hi ^= Z_EP_HI[this.ep]; }
      this.hlo = lo; this.hhi = hi;
    }

    clone() {
      const p = new Position(this.fen());
      return p;
    }

    fen() {
      const b = this.board;
      let s = '';
      for (let r = 0; r < 8; r++) {
        let empty = 0;
        for (let f = 0; f < 8; f++) {
          const p = b[21 + f + r * 10];
          if (!p) { empty++; continue; }
          if (empty) { s += empty; empty = 0; }
          s += pieceChar(p);
        }
        if (empty) s += empty;
        if (r < 7) s += '/';
      }
      let cs = '';
      if (this.castle & 1) cs += 'K';
      if (this.castle & 2) cs += 'Q';
      if (this.castle & 4) cs += 'k';
      if (this.castle & 8) cs += 'q';
      return s + ' ' + (this.side ? 'b' : 'w') + ' ' + (cs || '-') + ' ' + (this.ep ? sqName(this.ep) : '-') + ' ' + this.half + ' ' + this.full;
    }

    /** Position key without move counters (used for learning / books). */
    key() {
      return this.fen().split(' ').slice(0, 4).join(' ');
    }

    isAttacked(sq, by) {
      const b = this.board;
      if (by === WHITE) {
        if (b[sq + 9] === PAWN || b[sq + 11] === PAWN) return true;
      } else {
        if (b[sq - 9] === (PAWN | 8) || b[sq - 11] === (PAWN | 8)) return true;
      }
      const cb = by << 3;
      const kn = KNIGHT | cb, kg = KING | cb, bi = BISHOP | cb, rk = ROOK | cb, qn = QUEEN | cb;
      for (let i = 0; i < 8; i++) {
        if (b[sq + N_DIRS[i]] === kn) return true;
        if (b[sq + K_DIRS[i]] === kg) return true;
      }
      for (let i = 0; i < 4; i++) {
        const d = B_DIRS[i];
        let t = sq + d;
        while (b[t] === 0) t += d;
        if (b[t] === bi || b[t] === qn) return true;
      }
      for (let i = 0; i < 4; i++) {
        const d = R_DIRS[i];
        let t = sq + d;
        while (b[t] === 0) t += d;
        if (b[t] === rk || b[t] === qn) return true;
      }
      return false;
    }

    /** All pieces of color `by` attacking `sq` (as list of squares). */
    attackers(sq, by) {
      const b = this.board, out = [];
      const pawn = PAWN | (by << 3);
      if (by === WHITE) {
        if (b[sq + 9] === pawn) out.push(sq + 9);
        if (b[sq + 11] === pawn) out.push(sq + 11);
      } else {
        if (b[sq - 9] === pawn) out.push(sq - 9);
        if (b[sq - 11] === pawn) out.push(sq - 11);
      }
      const cb = by << 3;
      for (let i = 0; i < 8; i++) {
        if (b[sq + N_DIRS[i]] === (KNIGHT | cb)) out.push(sq + N_DIRS[i]);
        if (b[sq + K_DIRS[i]] === (KING | cb)) out.push(sq + K_DIRS[i]);
      }
      for (const d of B_DIRS) {
        let t = sq + d;
        while (b[t] === 0) t += d;
        if (b[t] === (BISHOP | cb) || b[t] === (QUEEN | cb)) out.push(t);
      }
      for (const d of R_DIRS) {
        let t = sq + d;
        while (b[t] === 0) t += d;
        if (b[t] === (ROOK | cb) || b[t] === (QUEEN | cb)) out.push(t);
      }
      return out;
    }

    inCheck() {
      return this.isAttacked(this.kings[this.side], this.side ^ 1);
    }

    /** Pseudo-legal move generation into buf starting at n. Returns new n. */
    gen(buf, n, capsOnly) {
      const b = this.board, us = this.side, them = us ^ 1;
      for (let i = 0; i < 64; i++) {
        const sq = MB64[i];
        const p = b[sq];
        if (p <= 0 || (p >> 3) !== us) continue;
        const t = p & 7;
        if (t === PAWN) {
          const dir = us === WHITE ? -10 : 10;
          const to = sq + dir;
          const promoRank = us === WHITE ? to < 30 : to > 90;
          if (b[to] === 0) {
            if (promoRank) {
              buf[n++] = mkMove(sq, to, QUEEN, 0);
              if (!capsOnly) {
                buf[n++] = mkMove(sq, to, KNIGHT, 0);
                buf[n++] = mkMove(sq, to, ROOK, 0);
                buf[n++] = mkMove(sq, to, BISHOP, 0);
              }
            } else if (!capsOnly) {
              buf[n++] = mkMove(sq, to, 0, 0);
              const startRank = us === WHITE ? (sq >= 81 && sq <= 88) : (sq >= 31 && sq <= 38);
              if (startRank && b[to + dir] === 0) buf[n++] = mkMove(sq, to + dir, 0, FL_DOUBLE);
            }
          }
          for (let k = -1; k <= 1; k += 2) {
            const c = to + k;
            const tp = b[c];
            if (tp > 0 && (tp >> 3) === them) {
              if (promoRank) {
                buf[n++] = mkMove(sq, c, QUEEN, FL_CAP);
                buf[n++] = mkMove(sq, c, KNIGHT, FL_CAP);
                buf[n++] = mkMove(sq, c, ROOK, FL_CAP);
                buf[n++] = mkMove(sq, c, BISHOP, FL_CAP);
              } else buf[n++] = mkMove(sq, c, 0, FL_CAP);
            } else if (c === this.ep && this.ep) {
              buf[n++] = mkMove(sq, c, 0, FL_CAP | FL_EP);
            }
          }
        } else if (t === KNIGHT || t === KING) {
          const dirs = t === KNIGHT ? N_DIRS : K_DIRS;
          for (let k = 0; k < 8; k++) {
            const to = sq + dirs[k];
            const tp = b[to];
            if (tp === 0) { if (!capsOnly) buf[n++] = mkMove(sq, to, 0, 0); }
            else if (tp > 0 && (tp >> 3) === them) buf[n++] = mkMove(sq, to, 0, FL_CAP);
          }
        } else {
          const dirs = t === BISHOP ? B_DIRS : t === ROOK ? R_DIRS : K_DIRS;
          for (let k = 0; k < dirs.length; k++) {
            const d = dirs[k];
            let to = sq + d;
            while (b[to] === 0) {
              if (!capsOnly) buf[n++] = mkMove(sq, to, 0, 0);
              to += d;
            }
            const tp = b[to];
            if (tp > 0 && (tp >> 3) === them) buf[n++] = mkMove(sq, to, 0, FL_CAP);
          }
        }
      }
      if (!capsOnly) {
        if (us === WHITE && this.kings[0] === 95) {
          if ((this.castle & 1) && b[96] === 0 && b[97] === 0 && !this.isAttacked(95, them) && !this.isAttacked(96, them) && !this.isAttacked(97, them))
            buf[n++] = mkMove(95, 97, 0, FL_CASTLE);
          if ((this.castle & 2) && b[94] === 0 && b[93] === 0 && b[92] === 0 && !this.isAttacked(95, them) && !this.isAttacked(94, them) && !this.isAttacked(93, them))
            buf[n++] = mkMove(95, 93, 0, FL_CASTLE);
        } else if (us === BLACK && this.kings[1] === 25) {
          if ((this.castle & 4) && b[26] === 0 && b[27] === 0 && !this.isAttacked(25, them) && !this.isAttacked(26, them) && !this.isAttacked(27, them))
            buf[n++] = mkMove(25, 27, 0, FL_CASTLE);
          if ((this.castle & 8) && b[24] === 0 && b[23] === 0 && b[22] === 0 && !this.isAttacked(25, them) && !this.isAttacked(24, them) && !this.isAttacked(23, them))
            buf[n++] = mkMove(25, 23, 0, FL_CASTLE);
        }
      }
      return n;
    }

    make(m) {
      const b = this.board;
      const from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, fl = m >>> 17;
      const us = this.side;
      const piece = b[from];
      const i = this.sp++;
      this.uMove[i] = m; this.uCastle[i] = this.castle; this.uEp[i] = this.ep; this.uPc[i] = piece;
      this.uHalf[i] = this.half; this.uLo[i] = this.hlo; this.uHi[i] = this.hhi;
      let lo = this.hlo, hi = this.hhi;
      if (this.ep) { lo ^= Z_EP_LO[this.ep]; hi ^= Z_EP_HI[this.ep]; }
      lo ^= Z_CASTLE_LO[this.castle]; hi ^= Z_CASTLE_HI[this.castle];
      let cap = 0;
      if (fl & FL_EP) {
        const cs = to + (us === WHITE ? 10 : -10);
        cap = b[cs]; b[cs] = 0;
        lo ^= Z_LO[cap * 120 + cs]; hi ^= Z_HI[cap * 120 + cs];
      } else if (b[to] > 0) {
        cap = b[to];
        lo ^= Z_LO[cap * 120 + to]; hi ^= Z_HI[cap * 120 + to];
      }
      this.uCap[i] = cap;
      if (cap) this.count--;
      lo ^= Z_LO[piece * 120 + from]; hi ^= Z_HI[piece * 120 + from];
      b[from] = 0;
      const np = promo ? (promo | (us << 3)) : piece;
      b[to] = np;
      lo ^= Z_LO[np * 120 + to]; hi ^= Z_HI[np * 120 + to];
      if ((piece & 7) === KING) {
        this.kings[us] = to;
        if (fl & FL_CASTLE) {
          let rf, rt;
          if (to === 97) { rf = 98; rt = 96; } else if (to === 93) { rf = 91; rt = 94; }
          else if (to === 27) { rf = 28; rt = 26; } else { rf = 21; rt = 24; }
          const rp = b[rf];
          b[rf] = 0; b[rt] = rp;
          lo ^= Z_LO[rp * 120 + rf] ^ Z_LO[rp * 120 + rt];
          hi ^= Z_HI[rp * 120 + rf] ^ Z_HI[rp * 120 + rt];
        }
      }
      this.castle &= CASTLE_MASK[from] & CASTLE_MASK[to];
      this.ep = (fl & FL_DOUBLE) ? ((from + to) >> 1) : 0;
      this.half = ((piece & 7) === PAWN || cap) ? 0 : this.half + 1;
      if (us === BLACK) this.full++;
      this.side = us ^ 1;
      lo ^= Z_SIDE_LO; hi ^= Z_SIDE_HI;
      lo ^= Z_CASTLE_LO[this.castle]; hi ^= Z_CASTLE_HI[this.castle];
      if (this.ep) { lo ^= Z_EP_LO[this.ep]; hi ^= Z_EP_HI[this.ep]; }
      this.hlo = lo; this.hhi = hi;
    }

    unmake() {
      const i = --this.sp;
      const m = this.uMove[i];
      const b = this.board;
      const from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, fl = m >>> 17;
      this.side ^= 1;
      const us = this.side;
      let piece = b[to];
      if (promo) piece = PAWN | (us << 3);
      b[from] = piece;
      const cap = this.uCap[i];
      if (cap) this.count++;
      if (fl & FL_EP) {
        b[to] = 0;
        b[to + (us === WHITE ? 10 : -10)] = cap;
      } else b[to] = cap;
      if ((piece & 7) === KING) {
        this.kings[us] = from;
        if (fl & FL_CASTLE) {
          let rf, rt;
          if (to === 97) { rf = 98; rt = 96; } else if (to === 93) { rf = 91; rt = 94; }
          else if (to === 27) { rf = 28; rt = 26; } else { rf = 21; rt = 24; }
          b[rf] = b[rt]; b[rt] = 0;
        }
      }
      this.castle = this.uCastle[i]; this.ep = this.uEp[i]; this.half = this.uHalf[i];
      this.hlo = this.uLo[i]; this.hhi = this.uHi[i];
      if (us === BLACK) this.full--;
    }

    makeNull() {
      const i = this.sp++;
      this.uMove[i] = 0; this.uCastle[i] = this.castle; this.uEp[i] = this.ep;
      this.uHalf[i] = this.half; this.uLo[i] = this.hlo; this.uHi[i] = this.hhi; this.uCap[i] = 0;
      if (this.ep) { this.hlo ^= Z_EP_LO[this.ep]; this.hhi ^= Z_EP_HI[this.ep]; }
      this.ep = 0;
      this.half++;
      this.side ^= 1;
      this.hlo ^= Z_SIDE_LO; this.hhi ^= Z_SIDE_HI;
    }

    unmakeNull() {
      const i = --this.sp;
      this.side ^= 1;
      this.ep = this.uEp[i]; this.half = this.uHalf[i];
      this.hlo = this.uLo[i]; this.hhi = this.uHi[i];
    }

    /** Make move only if legal; returns true if made. */
    makeIfLegal(m) {
      const us = this.side;
      this.make(m);
      if (this.isAttacked(this.kings[us], us ^ 1)) { this.unmake(); return false; }
      return true;
    }

    legalMoves() {
      const buf = new Int32Array(256);
      const n = this.gen(buf, 0, false);
      const out = [];
      for (let i = 0; i < n; i++) {
        if (this.makeIfLegal(buf[i])) { this.unmake(); out.push(buf[i]); }
      }
      return out;
    }

    isRepetition() {
      const n = this.sp;
      const lim = Math.max(0, n - this.half);
      for (let i = n - 2; i >= lim; i -= 2) {
        if (this.uLo[i] === this.hlo && this.uHi[i] === this.hhi) return true;
      }
      return false;
    }

    repetitionCount() {
      let c = 1;
      const n = this.sp;
      const lim = Math.max(0, n - this.half);
      for (let i = n - 2; i >= lim; i -= 2) {
        if (this.uLo[i] === this.hlo && this.uHi[i] === this.hhi) c++;
      }
      return c;
    }

    insufficientMaterial() {
      if (this.count > 3) return false;
      const b = this.board;
      let minors = 0, bishopsColor = [0, 0], knights = 0;
      for (let i = 0; i < 64; i++) {
        const p = b[MB64[i]];
        if (p <= 0) continue;
        const t = p & 7;
        if (t === KING) continue;
        if (t === PAWN || t === ROOK || t === QUEEN) return false;
        minors++;
        if (t === KNIGHT) knights++;
        else bishopsColor[((i >> 3) + i) & 1]++;
      }
      if (minors <= 1) return true;
      if (knights === 0 && (bishopsColor[0] === 0 || bishopsColor[1] === 0)) return true;
      return false;
    }

    /** Game status: {over, result: '1-0'|'0-1'|'1/2-1/2'|null, reason} */
    status() {
      const legal = this.legalMoves();
      if (legal.length === 0) {
        if (this.inCheck()) return { over: true, result: this.side === WHITE ? '0-1' : '1-0', reason: 'checkmate' };
        return { over: true, result: '1/2-1/2', reason: 'stalemate' };
      }
      if (this.half >= 100) return { over: true, result: '1/2-1/2', reason: 'fifty-move rule' };
      if (this.repetitionCount() >= 3) return { over: true, result: '1/2-1/2', reason: 'threefold repetition' };
      if (this.insufficientMaterial()) return { over: true, result: '1/2-1/2', reason: 'insufficient material' };
      return { over: false, result: null, reason: null };
    }

    moveToUci(m) {
      const pr = mPromo(m);
      return sqName(mFrom(m)) + sqName(mTo(m)) + (pr ? ' pnbrqk'[pr] : '');
    }

    uciToMove(uci) {
      if (!uci || uci.length < 4) return 0;
      const from = parseSq(uci.slice(0, 2)), to = parseSq(uci.slice(2, 4));
      const pr = uci.length > 4 ? ' pnbrqk'.indexOf(uci[4].toLowerCase()) : 0;
      for (const m of this.legalMoves()) {
        if (mFrom(m) === from && mTo(m) === to && mPromo(m) === (pr > 0 ? pr : 0)) return m;
      }
      return 0;
    }

    moveToSan(m, legal) {
      legal = legal || this.legalMoves();
      const b = this.board;
      const from = mFrom(m), to = mTo(m), fl = mFlags(m), pr = mPromo(m);
      const t = b[from] & 7;
      let san;
      if (fl & FL_CASTLE) san = (to === 97 || to === 27) ? 'O-O' : 'O-O-O';
      else {
        const cap = (fl & FL_CAP) !== 0;
        if (t === PAWN) {
          san = cap ? 'abcdefgh'[sqFile(from)] + 'x' + sqName(to) : sqName(to);
          if (pr) san += '=' + PIECE_CHARS[pr];
        } else {
          san = PIECE_CHARS[t];
          const amb = legal.filter((o) => o !== m && mTo(o) === to && (b[mFrom(o)] & 7) === t);
          if (amb.length) {
            const sameFile = amb.some((o) => sqFile(mFrom(o)) === sqFile(from));
            const sameRank = amb.some((o) => sqRank(mFrom(o)) === sqRank(from));
            if (!sameFile) san += 'abcdefgh'[sqFile(from)];
            else if (!sameRank) san += (sqRank(from) + 1);
            else san += sqName(from);
          }
          if (cap) san += 'x';
          san += sqName(to);
        }
      }
      this.make(m);
      if (this.inCheck()) san += this.legalMoves().length === 0 ? '#' : '+';
      this.unmake();
      return san;
    }

    sanToMove(san) {
      const clean = san.replace(/[+#!?]/g, '').replace(/0/g, 'O');
      const legal = this.legalMoves();
      for (const m of legal) {
        if (this.moveToSan(m, legal).replace(/[+#]/g, '') === clean) return m;
      }
      return 0;
    }

    pieceAt(name) {
      const p = this.board[parseSq(name)];
      return p > 0 ? pieceChar(p) : null;
    }

    /** Game phase 0 (bare kings) .. 24 (full material). */
    phase() {
      let ph = 0;
      for (let i = 0; i < 64; i++) {
        const p = this.board[MB64[i]];
        if (p > 0) ph += PHASE_W[p & 7];
      }
      return Math.min(24, ph);
    }
  }

  const PHASE_W = [0, 0, 1, 1, 2, 4, 0];
  const VALUE = [0, 100, 320, 330, 500, 900, 20000];

  const SEE_GAIN = new Int32Array(40);
  const SEE_SQ = new Int32Array(40), SEE_PC = new Int32Array(40);

  /** Least valuable attacker of `side` on `sq` (board possibly with pieces removed). Returns square or 0. */
  function leastAttacker(b, sq, side) {
    const cb = side << 3;
    const pawn = PAWN | cb;
    if (side === WHITE) { if (b[sq + 9] === pawn) return sq + 9; if (b[sq + 11] === pawn) return sq + 11; }
    else { if (b[sq - 9] === pawn) return sq - 9; if (b[sq - 11] === pawn) return sq - 11; }
    for (let i = 0; i < 8; i++) if (b[sq + N_DIRS[i]] === (KNIGHT | cb)) return sq + N_DIRS[i];
    let bq = 0, rq = 0, qq = 0;
    for (let i = 0; i < 4; i++) {
      const d = B_DIRS[i]; let t = sq + d;
      while (b[t] === 0) t += d;
      if (b[t] === (BISHOP | cb)) return t;
      if (b[t] === (QUEEN | cb)) qq = t;
    }
    for (let i = 0; i < 4; i++) {
      const d = R_DIRS[i]; let t = sq + d;
      while (b[t] === 0) t += d;
      if (b[t] === (ROOK | cb)) rq = t;
      else if (b[t] === (QUEEN | cb) && !qq) qq = t;
    }
    if (rq) return rq;
    if (qq) return qq;
    for (let i = 0; i < 8; i++) if (b[sq + K_DIRS[i]] === (KING | cb)) return sq + K_DIRS[i];
    return 0;
  }

  /** Static exchange evaluation of capture m (side to move). Board is restored afterwards. */
  function see(pos, m) {
    const b = pos.board;
    const from = mFrom(m), to = mTo(m);
    const ep = (mFlags(m) & FL_EP) !== 0;
    let side = pos.side;
    const gain = SEE_GAIN;
    let nRemoved = 0;
    const remove = (sq) => { SEE_SQ[nRemoved] = sq; SEE_PC[nRemoved] = b[sq]; nRemoved++; b[sq] = 0; };
    const targetVal = ep ? VALUE[PAWN] : VALUE[b[to] & 7];
    const toPiece = b[to];
    if (ep) remove(to + (side === WHITE ? 10 : -10));
    gain[0] = targetVal;
    let d = 0;
    let attackerSq = from, attackerVal = VALUE[b[from] & 7];
    // the capturing piece now stands on `to`; remove it from its origin
    remove(from);
    b[to] = 0;
    while (true) {
      d++;
      gain[d] = attackerVal - gain[d - 1];
      if (Math.max(-gain[d - 1], gain[d]) < 0) break;
      side ^= 1;
      const s2 = leastAttacker(b, to, side);
      if (!s2) break;
      if ((b[s2] & 7) === KING && leastAttacker(b, to, side ^ 1)) break;
      attackerVal = VALUE[b[s2] & 7];
      remove(s2);
      if (d >= 38) break;
    }
    for (let i = nRemoved - 1; i >= 0; i--) b[SEE_SQ[i]] = SEE_PC[i];
    b[to] = toPiece;
    while (--d) gain[d - 1] = -Math.max(-gain[d - 1], gain[d]);
    return gain[0];
  }

  /** Replay a list of UCI moves from a FEN. Returns position. */
  function replay(fen, uciMoves) {
    const p = new Position(fen || START_FEN);
    for (const u of uciMoves || []) {
      const m = p.uciToMove(u);
      if (!m) throw new Error('Illegal move in replay: ' + u);
      p.make(m);
    }
    return p;
  }

  const api = {
    WHITE, BLACK, PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, OFF, START_FEN,
    FL_CAP, FL_EP, FL_CASTLE, FL_DOUBLE, N_DIRS, B_DIRS, R_DIRS, K_DIRS,
    MB64, SQ64, VALUE, PHASE_W,
    sqFile, sqRank, makeSq, sqName, parseSq, pieceChar,
    mkMove, mFrom, mTo, mPromo, mFlags,
    Position, see, replay,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessCore = api;
})(typeof self !== 'undefined' ? self : this);
