/*
 * Shocker Chess - search engine.
 * Iterative deepening PVS alpha-beta with transposition table, quiescence, null-move pruning,
 * late-move reductions, killer/history ordering and a tapered evaluation.
 *
 * Two "learning" hooks make it play against *you* specifically:
 *  - Opponent model: in positions where you have played before, the search assumes you will
 *    likely repeat your habitual move (weighted by how consistently you played it). Lines that
 *    lead you into your known mistakes therefore look better to the bot, so it steers into them.
 *    The objective risk it accepts for this is capped (exploitCap).
 *  - Style weights derived from your weaknesses (trade into endgames, attack the king, keep the
 *    position complex...).
 */
(function (root) {
  'use strict';
  const C = (typeof module !== 'undefined' && module.exports) ? require('./chess-core.js')
    : (typeof importScripts === 'function' && !root.ChessCore ? (importScripts('chess-core.js'), root.ChessCore) : root.ChessCore);
  const { WHITE, BLACK, PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, MB64, Position } = C;

  const INF = 32000, MATE = 30000, MAXPLY = 96;

  const MG_VAL = [0, 100, 320, 335, 500, 950, 0];
  const EG_VAL = [0, 125, 300, 320, 530, 940, 0];
  const PHASE_W = [0, 0, 1, 1, 2, 4, 0];
  const SEE_VAL = [0, 100, 320, 330, 500, 900, 20000];

  // Piece-square tables, index 0 = a8 (white's point of view)
  const PST_MG = [
    null,
    [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5,
      0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
    [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30,
      -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
    [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10,
      -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
    [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
    [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5,
      0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
    [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30,
      -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
  ];
  const PST_EG = [
    null,
    [0, 0, 0, 0, 0, 0, 0, 0, 80, 80, 80, 80, 80, 80, 80, 80, 50, 50, 50, 50, 50, 50, 50, 50, 30, 30, 30, 30, 30, 30, 30, 30,
      15, 15, 15, 15, 15, 15, 15, 15, 5, 5, 5, 5, 5, 5, 5, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    PST_MG[2], PST_MG[3],
    [0, 0, 0, 0, 0, 0, 0, 0, 5, 5, 5, 5, 5, 5, 5, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    PST_MG[5],
    [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30,
      -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50],
  ];
  const PASSED_MG = [0, 5, 10, 18, 30, 50, 80, 0];
  const PASSED_EG = [0, 10, 18, 32, 55, 90, 140, 0];

  // Chebyshev distance & center distance on mailbox squares
  const DIST = new Int8Array(120 * 120);
  const CENTER = new Int8Array(120);
  for (let a = 0; a < 64; a++) {
    const sa = MB64[a], fa = a % 8, ra = a >> 3;
    CENTER[sa] = Math.max(3 - fa, fa - 4) + Math.max(3 - ra, ra - 4);
    for (let b = 0; b < 64; b++) {
      const sb = MB64[b], fb = b % 8, rb = b >> 3;
      DIST[sa * 120 + sb] = Math.max(Math.abs(fa - fb), Math.abs(ra - rb));
    }
  }

  const TT_BITS = 20, TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1;
  const TT_EXACT = 1, TT_LOWER = 2, TT_UPPER = 3;

  class Engine {
    constructor() {
      this.pos = new Position();
      this.ttLo = new Int32Array(TT_SIZE);
      this.ttHi = new Int32Array(TT_SIZE);
      this.ttMove = new Int32Array(TT_SIZE);
      this.ttScore = new Int16Array(TT_SIZE);
      this.ttDepth = new Int8Array(TT_SIZE);
      this.ttFlag = new Uint8Array(TT_SIZE);
      this.moveBuf = new Int32Array(256 * (MAXPLY + 8));
      this.scoreBuf = new Int32Array(256 * (MAXPLY + 8));
      this.killers = new Int32Array((MAXPLY + 8) * 2);
      this.history = new Int32Array(16 * 120);
      this.pvTable = new Int32Array((MAXPLY + 8) * (MAXPLY + 8));
      this.pvLen = new Int32Array(MAXPLY + 8);
      this.style = { botColor: -1, tradeBias: 0, kingAttack: 0, contempt: 0 };
      this.model = null;
      this.userColor = -1;
      this.exploitCap = 150;
      this.modelMaxPly = 6;
      this.noise = 0;
      this.useModel = false;
      this.nodes = 0;
    }

    clearTT() {
      this.ttLo.fill(0); this.ttHi.fill(0); this.ttFlag.fill(0);
    }

    setConfig(cfg) {
      if (cfg.style) Object.assign(this.style, cfg.style);
      if (typeof cfg.userColor === 'number') this.userColor = cfg.userColor;
      if (typeof cfg.exploitCap === 'number') this.exploitCap = cfg.exploitCap;
      if (cfg.model) this.loadModel(cfg.model);
      this.clearTT();
    }

    /** model entries: [{fen, moves: [{uci, n}]}] -> hash map for the search */
    loadModel(entries) {
      const map = new Map();
      const p = new Position();
      for (const e of entries) {
        try {
          p.load(e.fen);
          let total = 0;
          const moves = [], counts = [];
          for (const mv of e.moves) {
            const m = p.uciToMove(mv.uci);
            if (!m) continue;
            moves.push(m); counts.push(mv.n); total += mv.n;
          }
          if (!total) continue;
          const top = Math.max(...counts);
          // confidence grows with sample size and with how consistent the player is here
          const conf = Math.min(0.85, (total / (total + 1.5)) * (0.4 + 0.6 * top / total));
          map.set(p.hlo, { hhi: p.hhi, moves, probs: counts.map((c) => c / total), conf });
        } catch (err) { /* skip bad entry */ }
      }
      this.model = map.size ? map : null;
    }

    // ---------------------------------------------------------------- evaluation
    evaluate() {
      const pos = this.pos, b = pos.board;
      let mgW = 0, mgB = 0, egW = 0, egB = 0, phase = 0;
      const pawnCnt = [new Int8Array(10), new Int8Array(10)];
      const maxRankB = new Int8Array(10).fill(-1); // most advanced (highest rank) black pawn per file
      const minRankW = new Int8Array(10).fill(8);
      const pawns = [], rooks = [];
      let bishopsW = 0, bishopsB = 0, npW = 0, npB = 0;
      let matW = 0, matB = 0;
      for (let i = 0; i < 64; i++) {
        const sq = MB64[i];
        const p = b[sq];
        if (p <= 0) continue;
        const c = p >> 3, t = p & 7;
        const idx = c === WHITE ? i : (i ^ 56);
        let mg = MG_VAL[t] + PST_MG[t][idx], eg = EG_VAL[t] + PST_EG[t][idx];
        phase += PHASE_W[t];
        const f = (i & 7) + 1, r = 7 - (i >> 3);
        if (t === PAWN) {
          pawnCnt[c][f]++;
          if (c === WHITE) { if (r < minRankW[f]) minRankW[f] = r; } else if (r > maxRankB[f]) maxRankB[f] = r;
          pawns.push(sq, c, f, r);
        } else if (t !== KING) {
          if (c === WHITE) npW += MG_VAL[t]; else npB += MG_VAL[t];
          if (t === BISHOP) { if (c === WHITE) bishopsW++; else bishopsB++; }
          if (t === ROOK) rooks.push(sq, c, f);
          if (t >= BISHOP) {
            // sliding mobility
            const dirs = t === BISHOP ? C.B_DIRS : t === ROOK ? C.R_DIRS : C.K_DIRS;
            let mob = 0;
            for (let k = 0; k < dirs.length; k++) {
              const d = dirs[k];
              let s = sq + d;
              while (b[s] === 0) { mob++; s += d; }
              if (b[s] > 0 && (b[s] >> 3) !== c) mob++;
            }
            if (t === BISHOP) { mg += (mob - 6) * 4; eg += (mob - 6) * 4; }
            else if (t === ROOK) { mg += (mob - 7) * 2; eg += (mob - 7) * 4; }
            else { mg += (mob - 13) * 1; eg += (mob - 13) * 2; }
          } else if (t === KNIGHT) {
            let mob = 0;
            for (let k = 0; k < 8; k++) { const tp = b[sq + C.N_DIRS[k]]; if (tp === 0 || (tp > 0 && (tp >> 3) !== c)) mob++; }
            mg += (mob - 4) * 4; eg += (mob - 4) * 4;
          }
        }
        if (t !== KING) { if (c === WHITE) matW += MG_VAL[t]; else matB += MG_VAL[t]; }
        if (c === WHITE) { mgW += mg; egW += eg; } else { mgB += mg; egB += eg; }
      }
      // pawn structure
      for (let k = 0; k < pawns.length; k += 4) {
        const c = pawns[k + 1], f = pawns[k + 2], r = pawns[k + 3];
        const own = pawnCnt[c];
        let mg = 0, eg = 0;
        if (own[f - 1] === 0 && own[f + 1] === 0) { mg -= 12; eg -= 15; }
        if (own[f] > 1) { mg -= 8; eg -= 15; }
        let passed;
        if (c === WHITE) passed = maxRankB[f - 1] <= r && maxRankB[f] <= r && maxRankB[f + 1] <= r;
        else passed = minRankW[f - 1] >= r && minRankW[f] >= r && minRankW[f + 1] >= r;
        if (passed) {
          const rr = c === WHITE ? r : 7 - r;
          mg += PASSED_MG[rr]; eg += PASSED_EG[rr];
          // king proximity in endgames
          const sq = pawns[k];
          const ahead = sq + (c === WHITE ? -10 : 10);
          eg += (DIST[pos.kings[c ^ 1] * 120 + ahead] - DIST[pos.kings[c] * 120 + ahead]) * 5 * (rr > 3 ? 1 : 0);
        }
        if (c === WHITE) { mgW += mg; egW += eg; } else { mgB += mg; egB += eg; }
      }
      // rooks on open files
      for (let k = 0; k < rooks.length; k += 3) {
        const c = rooks[k + 1], f = rooks[k + 2];
        let v = 0;
        if (pawnCnt[c][f] === 0) v = pawnCnt[c ^ 1][f] === 0 ? 22 : 10;
        if (c === WHITE) { mgW += v; egW += v >> 1; } else { mgB += v; egB += v >> 1; }
      }
      if (bishopsW >= 2) { mgW += 30; egW += 45; }
      if (bishopsB >= 2) { mgB += 30; egB += 45; }
      // king shelter (middlegame)
      for (let c = 0; c < 2; c++) {
        const ks = pos.kings[c];
        const kr = C.sqRank(ks), kf = C.sqFile(ks);
        const homeRank = c === WHITE ? kr <= 1 : kr >= 6;
        let sh = 0;
        if (homeRank) {
          const fwd = c === WHITE ? -10 : 10;
          const myPawn = PAWN | (c << 3);
          for (let df = -1; df <= 1; df++) {
            if (kf + df < 0 || kf + df > 7) continue;
            const s1 = ks + df + fwd, s2 = s1 + fwd;
            if (b[s1] === myPawn) sh += 12; else if (b[s2] === myPawn) sh += 6; else sh -= 14;
            if (pawnCnt[c][kf + df + 1] === 0 && pawnCnt[c ^ 1][kf + df + 1] === 0) sh -= 12;
          }
        } else sh -= 25;
        if (c === WHITE) mgW += sh; else mgB += sh;
      }
      const ph = Math.min(24, phase);
      let score = ((mgW - mgB) * ph + (egW - egB) * (24 - ph)) / 24;

      // mop-up: help convert won endgames (drive the lone king to the edge)
      const diff = matW - matB;
      if (ph <= 8 && Math.abs(diff) >= 300) {
        const win = diff > 0 ? WHITE : BLACK;
        const loserK = pos.kings[win ^ 1], winK = pos.kings[win];
        const mop = CENTER[loserK] * 10 + (7 - DIST[winK * 120 + loserK]) * 4;
        score += win === WHITE ? mop : -mop;
      }

      // style adjustments from the bot's point of view
      const st = this.style;
      if (st.botColor === WHITE || st.botColor === BLACK) {
        const sgn = st.botColor === WHITE ? 1 : -1;
        const botEdge = sgn * diff;
        let adj = 0;
        if (st.tradeBias && botEdge >= -50) {
          const simplification = (2 * (2 * 320 + 2 * 335 + 2 * 500 + 950) - npW - npB) / 100;
          adj += st.tradeBias * simplification * 2;
        }
        if (st.kingAttack) {
          const uk = pos.kings[st.botColor ^ 1];
          let near = 0;
          for (let i = 0; i < 64; i++) {
            const sq = MB64[i], p = b[sq];
            if (p > 0 && (p >> 3) === st.botColor && (p & 7) >= KNIGHT && (p & 7) <= QUEEN && DIST[sq * 120 + uk] <= 2) near++;
          }
          adj += near * 9 * st.kingAttack * ph / 24;
        }
        score += sgn * adj;
      }

      if (pawnCnt[0].every((x) => x === 0) && pawnCnt[1].every((x) => x === 0) && Math.abs(diff) < 400) score /= 4;

      let v = (pos.side === WHITE ? score : -score) + 12;
      if (this.noise) {
        const h = Math.imul(pos.hlo ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
        v += (h % (2 * this.noise + 1)) - this.noise;
      }
      return v | 0;
    }

    hasNonPawn(side) {
      const b = this.pos.board;
      for (let i = 0; i < 64; i++) {
        const p = b[MB64[i]];
        if (p > 0 && (p >> 3) === side && (p & 7) >= KNIGHT && (p & 7) <= QUEEN) return true;
      }
      return false;
    }

    // ---------------------------------------------------------------- search
    checkTime() {
      if (this.nodeLimit && this.nodes >= this.nodeLimit) this.stop = true;
      if (this.canStop && Date.now() >= this.deadline) this.stop = true;
    }

    orderMoves(start, end, ttMove, ply) {
      const b = this.pos.board, mb = this.moveBuf, sb = this.scoreBuf;
      const k1 = this.killers[ply * 2], k2 = this.killers[ply * 2 + 1];
      for (let i = start; i < end; i++) {
        const m = mb[i];
        let s;
        if (m === ttMove) s = 2000000;
        else if (m & (C.FL_CAP << 17)) {
          const victim = (m >>> 17) & C.FL_EP ? PAWN : (b[(m >> 7) & 127] & 7);
          s = 1000000 + SEE_VAL[victim] * 10 - (b[m & 127] & 7);
          if ((m >> 14) & 7) s += 5000;
        } else if ((m >> 14) & 7) s = 950000 + ((m >> 14) & 7);
        else if (m === k1) s = 900000;
        else if (m === k2) s = 890000;
        else s = this.history[b[m & 127] * 120 + ((m >> 7) & 127)];
        sb[i] = s;
      }
    }

    pick(i, end) {
      const mb = this.moveBuf, sb = this.scoreBuf;
      let best = i;
      for (let j = i + 1; j < end; j++) if (sb[j] > sb[best]) best = j;
      if (best !== i) {
        const tm = mb[i]; mb[i] = mb[best]; mb[best] = tm;
        const ts = sb[i]; sb[i] = sb[best]; sb[best] = ts;
      }
      return mb[i];
    }

    qsearch(alpha, beta, ply) {
      this.nodes++;
      if ((this.nodes & 2047) === 0) this.checkTime();
      if (this.stop) return 0;
      const stand = this.evaluate();
      if (ply >= MAXPLY) return stand;
      if (stand >= beta) return stand;
      if (stand > alpha) alpha = stand;
      const pos = this.pos, b = pos.board;
      const start = ply * 256;
      const end = pos.gen(this.moveBuf, start, true);
      this.orderMoves(start, end, 0, ply);
      const us = pos.side;
      for (let i = start; i < end; i++) {
        const m = this.pick(i, end);
        const fl = m >>> 17;
        const victim = fl & C.FL_EP ? PAWN : (b[(m >> 7) & 127] & 7);
        const promo = (m >> 14) & 7;
        if (!promo && stand + SEE_VAL[victim] + 200 < alpha) continue; // delta pruning
        if (!promo && SEE_VAL[b[m & 127] & 7] > SEE_VAL[victim] && C.see(pos, m) < 0) continue;
        pos.make(m);
        if (pos.isAttacked(pos.kings[us], us ^ 1)) { pos.unmake(); continue; }
        const v = -this.qsearch(-beta, -alpha, ply + 1);
        pos.unmake();
        if (this.stop) return 0;
        if (v >= beta) return v;
        if (v > alpha) alpha = v;
      }
      return alpha;
    }

    negamax(depth, alpha, beta, ply, nullOk) {
      const pos = this.pos;
      if (this.useModel && ply > 0 && ply <= this.modelMaxPly && depth >= 2 && pos.side === this.userColor) {
        const e = this.model.get(pos.hlo);
        if (e && e.hhi === pos.hhi) return this.modelNode(e, depth, ply);
      }
      return this.search(depth, alpha, beta, ply, nullOk);
    }

    /** Value of a node where the user is to move and we know their habits here. */
    modelNode(e, depth, ply) {
      const pos = this.pos;
      const vBest = this.search(depth, -INF, INF, ply, true);
      if (this.stop || Math.abs(vBest) > MATE - 1000) return vBest;
      let sumP = 0, sumV = 0;
      const us = pos.side;
      for (let k = 0; k < e.moves.length; k++) {
        const m = e.moves[k];
        const from = m & 127;
        if (pos.board[from] <= 0 || (pos.board[from] >> 3) !== us) continue;
        pos.make(m);
        if (pos.isAttacked(pos.kings[us], us ^ 1)) { pos.unmake(); continue; }
        let v = -this.negamax(depth - 1, -INF, INF, ply + 1, true);
        pos.unmake();
        if (this.stop) return vBest;
        v = Math.max(-2500, Math.min(2500, v));
        sumP += e.probs[k]; sumV += e.probs[k] * v;
      }
      if (!sumP) return vBest;
      const pred = Math.min(vBest, sumV / sumP);
      let mix = vBest - e.conf * Math.min(1, sumP) * (vBest - pred);
      if (vBest - mix > this.exploitCap) mix = vBest - this.exploitCap;
      return mix | 0;
    }

    search(depth, alpha, beta, ply, nullOk) {
      const pos = this.pos;
      this.pvLen[ply] = ply;
      const pvNode = beta - alpha > 1;
      if (ply > 0) {
        this.nodes++;
        if ((this.nodes & 2047) === 0) this.checkTime();
        if (this.stop) return 0;
        if (pos.half >= 100 || pos.isRepetition() || pos.insufficientMaterial()) return this.drawScore();
        const ma = Math.max(alpha, -MATE + ply), mb = Math.min(beta, MATE - ply - 1);
        if (ma >= mb) return ma;
        if (ply >= MAXPLY) return this.evaluate();
      }
      const inCheck = pos.inCheck();
      if (inCheck) depth++;
      if (depth <= 0) return this.qsearch(alpha, beta, ply);

      // transposition table
      const idx = pos.hlo & TT_MASK;
      let ttMove = 0;
      if (this.ttFlag[idx] && this.ttLo[idx] === pos.hlo && this.ttHi[idx] === pos.hhi) {
        ttMove = this.ttMove[idx];
        if (ply > 0 && !pvNode && this.ttDepth[idx] >= depth) {
          let s = this.ttScore[idx];
          if (s > MATE - 1000) s -= ply; else if (s < -MATE + 1000) s += ply;
          const f = this.ttFlag[idx];
          if (f === TT_EXACT || (f === TT_LOWER && s >= beta) || (f === TT_UPPER && s <= alpha)) return s;
        }
      }

      let ev = 0;
      if (!inCheck && !pvNode) {
        ev = this.evaluate();
        // reverse futility pruning
        if (depth <= 3 && ev - 110 * depth >= beta && Math.abs(beta) < MATE - 1000) return ev;
        // null move pruning
        if (nullOk && depth >= 3 && ev >= beta && this.hasNonPawn(pos.side)) {
          const R = depth > 6 ? 3 : 2;
          pos.makeNull();
          const v = -this.negamax(depth - 1 - R, -beta, -beta + 1, ply + 1, false);
          pos.unmakeNull();
          if (this.stop) return 0;
          if (v >= beta) return Math.abs(v) > MATE - 1000 ? beta : v;
        }
      }
      const futile = !inCheck && !pvNode && depth <= 2 && ev + 150 * depth <= alpha;

      const start = ply * 256;
      const end = pos.gen(this.moveBuf, start, false);
      this.orderMoves(start, end, ttMove, ply);
      const us = pos.side;
      let best = -INF, bestMove = 0, legal = 0;
      const origAlpha = alpha;
      for (let i = start; i < end; i++) {
        const m = this.pick(i, end);
        const quiet = !(m & (C.FL_CAP << 17)) && !((m >> 14) & 7);
        pos.make(m);
        if (pos.isAttacked(pos.kings[us], us ^ 1)) { pos.unmake(); continue; }
        legal++;
        this.pvLen[ply + 1] = ply + 1;
        const givesCheck = pos.inCheck();
        if (futile && quiet && legal > 1 && !givesCheck) { pos.unmake(); continue; }
        let v;
        if (legal === 1) v = -this.negamax(depth - 1, -beta, -alpha, ply + 1, true);
        else {
          let R = 0;
          if (depth >= 3 && legal > 3 && quiet && !inCheck && !givesCheck) {
            R = 1 + (legal > 8 ? 1 : 0) + (pvNode ? 0 : 1);
            if (R > depth - 2) R = depth - 2;
          }
          v = -this.negamax(depth - 1 - R, -alpha - 1, -alpha, ply + 1, true);
          if (v > alpha && R) v = -this.negamax(depth - 1, -alpha - 1, -alpha, ply + 1, true);
          if (v > alpha && v < beta) v = -this.negamax(depth - 1, -beta, -alpha, ply + 1, true);
        }
        pos.unmake();
        if (this.stop) return 0;
        if (v > best) {
          best = v; bestMove = m;
          if (v > alpha) {
            alpha = v;
            // update PV
            const row = ply * (MAXPLY + 8), next = (ply + 1) * (MAXPLY + 8);
            this.pvTable[row + ply] = m;
            for (let j = ply + 1; j < this.pvLen[ply + 1]; j++) this.pvTable[row + j] = this.pvTable[next + j];
            this.pvLen[ply] = Math.max(ply + 1, this.pvLen[ply + 1]);
            if (v >= beta) {
              if (quiet) {
                if (this.killers[ply * 2] !== m) { this.killers[ply * 2 + 1] = this.killers[ply * 2]; this.killers[ply * 2] = m; }
                const hi = pos.board[m & 127] * 120 + ((m >> 7) & 127);
                this.history[hi] += depth * depth;
                if (this.history[hi] > 800000) for (let j = 0; j < this.history.length; j++) this.history[j] >>= 1;
              }
              break;
            }
          }
        }
      }
      if (legal === 0) return inCheck ? -MATE + ply : this.drawScore();

      // store
      let s = best;
      if (s > MATE - 1000) s += ply; else if (s < -MATE + 1000) s -= ply;
      this.ttLo[idx] = pos.hlo; this.ttHi[idx] = pos.hhi; this.ttMove[idx] = bestMove;
      this.ttScore[idx] = s; this.ttDepth[idx] = depth;
      this.ttFlag[idx] = best >= beta ? TT_LOWER : best > origAlpha ? TT_EXACT : TT_UPPER;
      return best;
    }

    drawScore() {
      // contempt: the bot avoids draws when it believes it is the stronger side
      const c = this.style.contempt || 0;
      if (!c || this.style.botColor < 0) return 0;
      return this.pos.side === this.style.botColor ? -c : c;
    }

    /**
     * Search a position.
     * opts: {fen, moves, timeMs, maxDepth, nodeLimit, useModel, noise, onInfo}
     * returns {best (uci), score (cp, side to move), mate, pv: [uci], depth, nodes}
     */
    go(opts) {
      const pos = this.pos;
      pos.load(opts.fen || C.START_FEN);
      for (const u of opts.moves || []) {
        const m = pos.uciToMove(u);
        if (!m) throw new Error('illegal move ' + u);
        pos.make(m);
      }
      this.useModel = !!(opts.useModel && this.model && this.userColor >= 0);
      this.noise = opts.noise || 0;
      this.nodes = 0;
      this.stop = false;
      this.canStop = false;
      this.nodeLimit = opts.nodeLimit || 0;
      const timeMs = opts.timeMs || 1000;
      const start = Date.now();
      this.deadline = start + timeMs;
      const maxDepth = Math.min(opts.maxDepth || 64, MAXPLY - 10);
      this.killers.fill(0);
      for (let j = 0; j < this.history.length; j++) this.history[j] >>= 3;

      const legal = pos.legalMoves();
      if (legal.length === 0) return { best: null, score: pos.inCheck() ? -MATE : 0, mate: pos.inCheck() ? 0 : null, pv: [], depth: 0, nodes: 0, timeMs: 0 };

      let result = null;
      let prevScore = 0;
      for (let depth = 1; depth <= maxDepth; depth++) {
        let alpha = -INF, beta = INF, delta = 40;
        if (depth >= 5 && Math.abs(prevScore) < MATE - 1000) { alpha = prevScore - delta; beta = prevScore + delta; }
        let score;
        while (true) {
          score = this.search(depth, alpha, beta, 0, false);
          if (this.stop) break;
          if (score <= alpha) { alpha = Math.max(-INF, alpha - delta); delta *= 2; }
          else if (score >= beta) { beta = Math.min(INF, beta + delta); delta *= 2; }
          else break;
          if (delta > 1000) { alpha = -INF; beta = INF; }
        }
        if (this.stop && result) break;
        const pv = [];
        for (let j = 0; j < this.pvLen[0]; j++) pv.push(this.pvTable[j]);
        if (!pv.length || !legal.includes(pv[0])) {
          if (this.stop && result) break;
          pv.length = 0;
          pv.push(this.ttMove[pos.hlo & TT_MASK] && legal.includes(this.ttMove[pos.hlo & TT_MASK]) ? this.ttMove[pos.hlo & TT_MASK] : legal[0]);
        }
        prevScore = score;
        result = { bestMove: pv[0], score, pvMoves: pv, depth, nodes: this.nodes, timeMs: Date.now() - start };
        this.canStop = true;
        if (opts.onInfo) opts.onInfo(this.describe(result));
        if (Math.abs(score) > MATE - 1000 && depth > 6) break;
        if (legal.length === 1 && depth >= 4) break;
        if (Date.now() - start > timeMs * 0.55) break; // next iteration would not finish
        if (this.stop) break;
      }
      return this.describe(result);
    }

    describe(r) {
      const pos = this.pos;
      // convert PV to uci by replaying on the position
      const pv = [];
      let made = 0;
      for (const m of r.pvMoves) {
        const legal = pos.legalMoves();
        if (!legal.includes(m)) break;
        pv.push(pos.moveToUci(m));
        pos.make(m); made++;
      }
      while (made--) pos.unmake();
      let mate = null;
      if (Math.abs(r.score) > MATE - 1000) {
        const plies = MATE - Math.abs(r.score);
        mate = (r.score > 0 ? 1 : -1) * Math.ceil(plies / 2);
      }
      return { best: pv[0] || pos.moveToUci(r.bestMove), score: r.score, mate, pv, depth: r.depth, nodes: r.nodes, timeMs: r.timeMs };
    }
  }

  // --------------------------------------------------------------- worker glue
  if (typeof importScripts === 'function' && typeof module === 'undefined') {
    const engine = new Engine();
    root.onmessage = (ev) => {
      const msg = ev.data;
      try {
        if (msg.type === 'config') {
          engine.setConfig(msg);
          root.postMessage({ type: 'configured', id: msg.id });
        } else if (msg.type === 'go') {
          const res = engine.go({
            fen: msg.fen, moves: msg.moves, timeMs: msg.timeMs, maxDepth: msg.maxDepth,
            nodeLimit: msg.nodeLimit, useModel: msg.useModel, noise: msg.noise,
            onInfo: msg.info ? (info) => root.postMessage({ type: 'info', id: msg.id, info }) : null,
          });
          root.postMessage({ type: 'done', id: msg.id, result: res });
        } else if (msg.type === 'newgame') {
          engine.clearTT();
        }
      } catch (err) {
        root.postMessage({ type: 'error', id: msg.id, error: String(err && err.stack || err) });
      }
    };
  }

  const api = { Engine, MATE, INF };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ShockerEngine = api;
})(typeof self !== 'undefined' ? self : this);
