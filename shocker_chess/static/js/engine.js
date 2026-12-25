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

  // ---- evaluation features (each has a middlegame and an endgame weight) ----
  const F_MAT = 0, F_PST = 5, F_PASSED = 389, F_ISO = 397, F_DBL = 398, F_ROPEN = 399, F_RSEMI = 400,
    F_BPAIR = 401, F_MOB = 402, F_SH1 = 406, F_SH2 = 407, F_SHMISS = 408, F_KOPEN = 409, F_KNOTHOME = 410,
    F_PKPROX = 411, F_TEMPO = 412, F_KATT = 413, F_ROOK7 = 417, F_PTHREAT = 418, F_PBLOCK = 419,
    F_PSUPP = 420, F_OUTPOST = 421, NF = 422;

  /** Hand-written starting weights (used when no tuned parameters are available). */
  function defaultParams() {
    const mg = new Array(NF).fill(0), eg = new Array(NF).fill(0);
    const mobBase = [0, 0, 4 * 4, 6 * 4, 7 * 2, 13 * 1], mobBaseEg = [0, 0, 4 * 4, 6 * 4, 7 * 4, 13 * 2];
    for (let t = 1; t <= 5; t++) { mg[F_MAT + t - 1] = MG_VAL[t] - mobBase[t]; eg[F_MAT + t - 1] = EG_VAL[t] - mobBaseEg[t]; }
    for (let t = 1; t <= 6; t++) for (let i = 0; i < 64; i++) { mg[F_PST + (t - 1) * 64 + i] = PST_MG[t][i]; eg[F_PST + (t - 1) * 64 + i] = PST_EG[t][i]; }
    for (let r = 0; r < 8; r++) { mg[F_PASSED + r] = PASSED_MG[r]; eg[F_PASSED + r] = PASSED_EG[r]; }
    mg[F_ISO] = -12; eg[F_ISO] = -15; mg[F_DBL] = -8; eg[F_DBL] = -15;
    mg[F_ROPEN] = 22; eg[F_ROPEN] = 11; mg[F_RSEMI] = 10; eg[F_RSEMI] = 5; mg[F_BPAIR] = 30; eg[F_BPAIR] = 45;
    [[4, 4], [4, 4], [2, 4], [1, 2]].forEach(([a, b], k) => { mg[F_MOB + k] = a; eg[F_MOB + k] = b; });
    mg[F_SH1] = 12; mg[F_SH2] = 6; mg[F_SHMISS] = -14; mg[F_KOPEN] = -12; mg[F_KNOTHOME] = -25;
    eg[F_PKPROX] = 5; mg[F_TEMPO] = 12; eg[F_TEMPO] = 12;
    return { mg, eg };
  }

  function loadParams() {
    let P = null;
    try {
      if (typeof module !== 'undefined' && module.exports) P = require('./eval-params.js');
      else if (root.SHOCKER_PARAMS) P = root.SHOCKER_PARAMS;
      else if (typeof importScripts === 'function') { importScripts('eval-params.js'); P = root.SHOCKER_PARAMS; }
    } catch (e) { P = null; }
    if (!P || !P.mg || P.mg.length !== NF) P = defaultParams();
    return P;
  }

  /**
   * Neural evaluation (NNUE-style): 768 piece-square inputs seen from both sides,
   * one hidden layer (clipped ReLU), 8 output buckets chosen by material.
   * Weights come from nnue-net.js (generated by tools/nnue/export.js).
   */
  function decodeF32(b64) {
    let bytes;
    if (typeof Buffer !== 'undefined') bytes = Buffer.from(b64, 'base64');
    else { const s = atob(b64); bytes = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i); }
    const out = new Float32Array(bytes.length / 4);
    new Uint8Array(out.buffer).set(bytes);
    return out;
  }

  const NN_QA = 2048, NN_QB = 1024;
  const NN_WASM = /* NN_WASM */ 'AGFzbQEAAAABKwVgBX9/f39/AGAGf39/f39/AGAHf39/f39/fwBgA39/fwBgBX9/f39/AX8DBgUAAQIDBAUDAQABByIGA21lbQIAAmQyAAACZDMAAQJkNAACA2FkZAADA291dAAECqQDBT8BAX8DQCABIAVqIAAgBWr9AAQAIAIgBWr9AAQA/Y4BIAMgBWr9AAQA/ZEB/QsEACAFQRBqIQUgBSAESQ0ACwtLAQF/A0AgASAGaiAAIAZq/QAEACACIAZq/QAEAP2OASADIAZq/QAEAP2RASAEIAZq/QAEAP2RAf0LBAAgBkEQaiEGIAYgBUkNAAsLVwEBfwNAIAEgB2ogACAHav0ABAAgAiAHav0ABAD9jgEgAyAHav0ABAD9kQEgBCAHav0ABAD9jgEgBSAHav0ABAD9kQH9CwQAIAdBEGohByAHIAZJDQALCzMBAX8DQCAAIANqIAAgA2r9AAQAIAEgA2r9AAQA/Y4B/QsEACADQRBqIQMgAyACSQ0ACwuJAQMBfwN7AX8gBP0QIQggAiADaiEJA0AgBiAAIAVq/QAEACAH/ZgBIAj9lgEgAiAFav0ABAD9ugH9rgEhBiAGIAEgBWr9AAQAIAf9mAEgCP2WASAJIAVq/QAEAP26Af2uASEGIAVBEGohBSAFIANJDQALIAb9GwAgBv0bAWogBv0bAiAG/RsDamoL';
  function loadNet() {
    let N = null;
    try {
      if (typeof module !== 'undefined' && module.exports) {
        const f = process.env.SHOCKER_NET;
        N = f === 'none' ? null : require(f || './nnue-net.js');
      } else if (root.SHOCKER_NET) N = root.SHOCKER_NET;
      else if (typeof importScripts === 'function') { importScripts('nnue-net.js'); N = root.SHOCKER_NET; }
    } catch (e) { N = null; }
    if (!N || !N.data) return null;
    const all = decodeF32(N.data), H = N.hidden, NB = N.buckets;
    let o = 0;
    const take = (n) => { const a = all.subarray(o, o + n); o += n; return a; };
    const net = { H, NB, residual: !!N.residual, scale: N.scale || 400, w1: take(768 * H), b1: take(H), w2: take(NB * 2 * H), b2: take(NB) };
    if (o !== all.length) return null;
    // integer accumulators: first-layer weights scaled by NN_QA and rounded
    net.w1q = new Int16Array(net.w1.length);
    for (let i = 0; i < net.w1.length; i++) net.w1q[i] = Math.round(net.w1[i] * NN_QA);
    net.b1q = new Int32Array(H);
    for (let i = 0; i < H; i++) net.b1q[i] = Math.round(net.b1[i] * NN_QA);
    net.w2d = Float64Array.from(net.w2, (x) => x / NN_QA);
    net.w2q = new Int16Array(net.w2.length);
    for (let i = 0; i < net.w2.length; i++) net.w2q[i] = Math.max(-32767, Math.min(32767, Math.round(net.w2[i] * NN_QB)));
    return net;
  }
  // feature row offset for piece p (color<<3 | type) on mailbox square sq, perspective P
  const NN_ROW = new Int32Array(2 * 16 * 120).fill(-1);
  for (let P = 0; P < 2; P++) for (let c = 0; c < 2; c++) for (let t = 1; t <= 6; t++) for (let i = 0; i < 64; i++) {
    NN_ROW[(P * 16 + ((c << 3) | t)) * 120 + MB64[i]] = ((c ^ P) * 6 + t - 1) * 64 + (P ? i ^ 56 : i);
  }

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

  // late-move reduction table [depth][moveNumber]
  const LMR = new Int8Array(64 * 64);
  for (let d = 1; d < 64; d++) for (let n = 1; n < 64; n++) LMR[d * 64 + n] = Math.floor(0.75 + Math.log(d) * Math.log(n) / 2.25);

  const EV_SIZE = 1 << 18, EV_MASK = EV_SIZE - 1;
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
      this.quietBuf = new Int32Array((MAXPLY + 8) * 64);
      this.history = new Int32Array(16 * 120);
      this.pvTable = new Int32Array((MAXPLY + 8) * (MAXPLY + 8));
      this.pvLen = new Int32Array(MAXPLY + 8);
      const params = loadParams();
      this.WM = Float64Array.from(params.mg);
      this.WE = Float64Array.from(params.eg);
      this.sm = new Float64Array(2); this.se = new Float64Array(2);
      this.pawnCnt0 = new Int8Array(10); this.pawnCnt1 = new Int8Array(10);
      this.maxRankB = new Int8Array(10); this.minRankW = new Int8Array(10);
      this.pawnAtt0 = new Int8Array(120); this.pawnAtt1 = new Int8Array(120);
      this.pawnList = new Int32Array(64); this.rookList = new Int32Array(40);
      this.T = null;
      this.evKey = new Int32Array(EV_SIZE); this.evLo = new Int32Array(EV_SIZE); this.evVal = new Int32Array(EV_SIZE);
      this.style = { botColor: -1, tradeBias: 0, kingAttack: 0, contempt: 0 };
      this.nn = loadNet();
      if (this.nn) {
        const NS = 4096;
        this.acc = new Int32Array(NS * 2 * this.nn.H);
        this.accLo = new Int32Array(NS); this.accHi = new Int32Array(NS); this.accOk = new Uint8Array(NS);
        this.nnInitWasm(NS);
      }
      this.model = null;
      this.userColor = -1;
      this.exploitCap = 150;
      this.modelMaxPly = 6;
      this.noise = 0;
      this.noiseSeed = 0; // varies the noise between games
      this.useModel = false;
      this.nodes = 0;
    }

    clearTT() {
      this.ttLo.fill(0); this.ttHi.fill(0); this.ttFlag.fill(0);
      this.evKey.fill(0); this.evLo.fill(0);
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
    /** Add n occurrences of feature f for color c (and record it when tracing for tuning). */
    add(c, f, n) {
      this.sm[c] += this.WM[f] * n;
      this.se[c] += this.WE[f] * n;
      if (this.T) this.T[c * NF + f] += n;
    }

    /**
     * Static evaluation from the side to move's point of view.
     * T (optional Float64Array(2*NF)) receives the feature counts, for tuning.
     */
    evaluate(T) {
      if (!T) {
        const ei = this.pos.hlo & EV_MASK;
        if (this.evKey[ei] === this.pos.hhi && this.evLo[ei] === this.pos.hlo) return this.evVal[ei];
        const v = this.evaluateFull(null);
        this.evKey[ei] = this.pos.hhi; this.evLo[ei] = this.pos.hlo; this.evVal[ei] = v;
        return v;
      }
      return this.evaluateFull(T);
    }

    evaluateFull(T) {
      if (this.nn && !T) return this.evaluateNN();
      return this.evaluateClassic(T);
    }

    evaluateClassic(T) {
      const pos = this.pos, b = pos.board;
      this.T = T || null;
      const sm = this.sm, se = this.se;
      sm[0] = sm[1] = se[0] = se[1] = 0;
      let phase = 0;
      const pawnCnt0 = this.pawnCnt0, pawnCnt1 = this.pawnCnt1;
      pawnCnt0.fill(0); pawnCnt1.fill(0);
      const maxRankB = this.maxRankB, minRankW = this.minRankW;
      maxRankB.fill(-1); minRankW.fill(8);
      const pa0 = this.pawnAtt0, pa1 = this.pawnAtt1;
      pa0.fill(0); pa1.fill(0);
      const pawns = this.pawnList; let np = 0;
      // pass 1: pawns
      for (let i = 0; i < 64; i++) {
        const sq = MB64[i], p = b[sq];
        if (p !== PAWN && p !== (PAWN | 8)) continue;
        const c = p >> 3, f = (i & 7) + 1, r = 7 - (i >> 3);
        if (c === WHITE) { pawnCnt0[f]++; if (r < minRankW[f]) minRankW[f] = r; pa0[sq - 9] = 1; pa0[sq - 11] = 1; }
        else { pawnCnt1[f]++; if (r > maxRankB[f]) maxRankB[f] = r; pa1[sq + 9] = 1; pa1[sq + 11] = 1; }
        pawns[np++] = sq; pawns[np++] = c; pawns[np++] = f; pawns[np++] = r;
      }
      const rooks = this.rookList; let nr = 0;
      let bishops0 = 0, bishops1 = 0, npW = 0, npB = 0, matW = 0, matB = 0;
      const k0 = pos.kings[0], k1 = pos.kings[1];
      // pass 2: all pieces
      for (let i = 0; i < 64; i++) {
        const sq = MB64[i];
        const p = b[sq];
        if (p <= 0) continue;
        const c = p >> 3, t = p & 7;
        const idx = c === WHITE ? i : (i ^ 56);
        if (t !== KING) this.add(c, F_MAT + t - 1, 1);
        this.add(c, F_PST + (t - 1) * 64 + idx, 1);
        phase += PHASE_W[t];
        if (t === PAWN || t === KING) continue;
        if (c === WHITE) { npW += MG_VAL[t]; matW += MG_VAL[t]; } else { npB += MG_VAL[t]; matB += MG_VAL[t]; }
        const enemyK = c === WHITE ? k1 : k0;
        const enemyPA = c === WHITE ? pa1 : pa0;
        if (enemyPA[sq]) this.add(c, F_PTHREAT, 1);
        let mob = 0, katt = 0;
        if (t === KNIGHT) {
          for (let k = 0; k < 8; k++) {
            const s2 = sq + C.N_DIRS[k], tp = b[s2];
            if (tp === 0 || (tp > 0 && (tp >> 3) !== c)) { mob++; if (DIST[s2 * 120 + enemyK] <= 1) katt++; }
          }
          const rr = c === WHITE ? 7 - (i >> 3) : (i >> 3);
          if (rr >= 3 && rr <= 5 && (c === WHITE ? pa0[sq] : pa1[sq]) && !enemyPA[sq]) this.add(c, F_OUTPOST, 1);
        } else {
          const dirs = t === BISHOP ? C.B_DIRS : t === ROOK ? C.R_DIRS : C.K_DIRS;
          for (let k = 0; k < dirs.length; k++) {
            const d = dirs[k];
            let s2 = sq + d;
            while (b[s2] === 0) { mob++; if (DIST[s2 * 120 + enemyK] <= 1) katt++; s2 += d; }
            if (b[s2] > 0 && (b[s2] >> 3) !== c) { mob++; if (DIST[s2 * 120 + enemyK] <= 1) katt++; }
          }
          if (t === BISHOP) { if (c === WHITE) bishops0++; else bishops1++; }
          else if (t === ROOK) {
            rooks[nr++] = c; rooks[nr++] = (i & 7) + 1;
            const rr = c === WHITE ? 7 - (i >> 3) : (i >> 3);
            if (rr === 6) this.add(c, F_ROOK7, 1);
          }
        }
        this.add(c, F_MOB + t - 2, mob);
        if (katt) this.add(c, F_KATT + t - 2, katt);
      }
      // pawn structure
      for (let k = 0; k < np; k += 4) {
        const sq = pawns[k], c = pawns[k + 1], f = pawns[k + 2], r = pawns[k + 3];
        const own = c === WHITE ? pawnCnt0 : pawnCnt1;
        if (own[f - 1] === 0 && own[f + 1] === 0) this.add(c, F_ISO, 1);
        if (own[f] > 1) this.add(c, F_DBL, 1);
        if (c === WHITE ? pa0[sq] : pa1[sq]) this.add(c, F_PSUPP, 1);
        let passed;
        if (c === WHITE) passed = maxRankB[f - 1] <= r && maxRankB[f] <= r && maxRankB[f + 1] <= r;
        else passed = minRankW[f - 1] >= r && minRankW[f] >= r && minRankW[f + 1] >= r;
        if (passed) {
          const rr = c === WHITE ? r : 7 - r;
          this.add(c, F_PASSED + rr, 1);
          const ahead = sq + (c === WHITE ? -10 : 10);
          if (b[ahead] !== 0) this.add(c, F_PBLOCK, 1);
          if (rr > 3) this.add(c, F_PKPROX, DIST[pos.kings[c ^ 1] * 120 + ahead] - DIST[pos.kings[c] * 120 + ahead]);
        }
      }
      for (let k = 0; k < nr; k += 2) {
        const c = rooks[k], f = rooks[k + 1];
        const own = c === WHITE ? pawnCnt0 : pawnCnt1, opp = c === WHITE ? pawnCnt1 : pawnCnt0;
        if (own[f] === 0) this.add(c, opp[f] === 0 ? F_ROPEN : F_RSEMI, 1);
      }
      if (bishops0 >= 2) this.add(0, F_BPAIR, 1);
      if (bishops1 >= 2) this.add(1, F_BPAIR, 1);
      // king shelter
      for (let c = 0; c < 2; c++) {
        const ks = pos.kings[c];
        const kr = C.sqRank(ks), kf = C.sqFile(ks);
        const homeRank = c === WHITE ? kr <= 1 : kr >= 6;
        if (!homeRank) { this.add(c, F_KNOTHOME, 1); continue; }
        const fwd = c === WHITE ? -10 : 10;
        const myPawn = PAWN | (c << 3);
        const own = c === WHITE ? pawnCnt0 : pawnCnt1, opp = c === WHITE ? pawnCnt1 : pawnCnt0;
        for (let df = -1; df <= 1; df++) {
          if (kf + df < 0 || kf + df > 7) continue;
          const s1 = ks + df + fwd, s2 = s1 + fwd;
          if (b[s1] === myPawn) this.add(c, F_SH1, 1); else if (b[s2] === myPawn) this.add(c, F_SH2, 1); else this.add(c, F_SHMISS, 1);
          if (own[kf + df + 1] === 0 && opp[kf + df + 1] === 0) this.add(c, F_KOPEN, 1);
        }
      }
      this.add(pos.side, F_TEMPO, 1);
      const ph = Math.min(24, phase);
      this.lastPhase = ph;
      let score = ((sm[0] - sm[1]) * ph + (se[0] - se[1]) * (24 - ph)) / 24;
      this.lastNonlinear = false;

      // mop-up: help convert won endgames (drive the lone king to the edge)
      const diff = matW - matB;
      if (ph <= 8 && Math.abs(diff) >= 300) {
        const win = diff > 0 ? WHITE : BLACK;
        const loserK = pos.kings[win ^ 1], winK = pos.kings[win];
        const mop = CENTER[loserK] * 10 + (7 - DIST[winK * 120 + loserK]) * 4;
        score += win === WHITE ? mop : -mop;
        this.lastNonlinear = true;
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

      if (np === 0 && Math.abs(diff) < 400) { score /= 4; this.lastNonlinear = true; }

      let v = (pos.side === WHITE ? score : -score);
      if (this.noise) {
        const h = Math.imul(pos.hlo ^ this.noiseSeed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
        v += (h % (2 * this.noise + 1)) - this.noise;
      }
      return v | 0;
    }

    /** Move the accumulators into WebAssembly memory and use the SIMD kernel, when available. */
    nnInitWasm(NS) {
      if (!NN_WASM || typeof WebAssembly === 'undefined' || (typeof process !== 'undefined' && process.env && process.env.SHOCKER_NO_WASM)) return;
      try {
        const nn = this.nn, H = nn.H, nb = H * 2;
        if (H % 8) return;
        let bytes;
        if (typeof Buffer !== 'undefined') bytes = Buffer.from(NN_WASM, 'base64');
        else { const t = atob(NN_WASM); bytes = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) bytes[i] = t.charCodeAt(i); }
        const inst = new WebAssembly.Instance(new WebAssembly.Module(bytes), {});
        const W1 = 0, B1 = 768 * nb, W2 = B1 + nb, ACC = (W2 + 16 * nb + 15) & ~15;
        const total = ACC + NS * 2 * nb;
        const mem = inst.exports.mem;
        if (total > mem.buffer.byteLength) mem.grow(Math.ceil((total - mem.buffer.byteLength) / 65536));
        const v = new Int16Array(mem.buffer);
        v.set(nn.w1q, W1 >> 1);
        for (let j = 0; j < H; j++) v[(B1 >> 1) + j] = nn.b1q[j];
        v.set(nn.w2q, W2 >> 1);
        this.wx = inst.exports; this.wv = v;
        this.wo = { W1, B1, W2, ACC, nb };
        this.nnRefresh = this.nnRefreshW; this.nnDelta = this.nnDeltaW; this.nnOut = this.nnOutW;
        this.acc = null;
      } catch (e) { this.wx = null; }
    }

    nnRefreshW(k) {
      const H = this.nn.H, { W1, B1, ACC, nb } = this.wo, v = this.wv, x = this.wx, b = this.pos.board;
      for (let P = 0; P < 2; P++) {
        const dst = ACC + (k * 2 + P) * nb;
        v.copyWithin(dst >> 1, B1 >> 1, (B1 >> 1) + H);
        for (let i = 0; i < 64; i++) {
          const sq = MB64[i], p = b[sq];
          if (p > 0) x.add(dst, W1 + NN_ROW[(P * 16 + p) * 120 + sq] * nb, nb);
        }
      }
    }

    nnDeltaW(k) {
      const { W1, ACC, nb } = this.wo, pos = this.pos, x = this.wx;
      const m = pos.uMove[k];
      const src = ACC + k * 2 * nb, dst = src + 2 * nb;
      if (!m) { this.wv.copyWithin(dst >> 1, src >> 1, (src + 2 * nb) >> 1); return; }
      const from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, fl = m >>> 17;
      const pc = pos.uPc[k], us = pc >> 3, cap = pos.uCap[k];
      const np = promo ? (promo | (us << 3)) : pc;
      for (let P = 0; P < 2; P++) {
        const base = P * 16, s0 = src + P * nb, d0 = dst + P * nb;
        const r1 = W1 + NN_ROW[(base + pc) * 120 + from] * nb, r2 = W1 + NN_ROW[(base + np) * 120 + to] * nb;
        if (cap) {
          const cs = (fl & 2) ? to + (us === WHITE ? 10 : -10) : to;
          x.d3(s0, d0, r2, r1, W1 + NN_ROW[(base + cap) * 120 + cs] * nb, nb);
        } else if (fl & 4) {
          let rf, rt;
          if (to === 97) { rf = 98; rt = 96; } else if (to === 93) { rf = 91; rt = 94; }
          else if (to === 27) { rf = 28; rt = 26; } else { rf = 21; rt = 24; }
          const rk = base + (ROOK | (us << 3));
          x.d4(s0, d0, r2, r1, W1 + NN_ROW[rk * 120 + rt] * nb, W1 + NN_ROW[rk * 120 + rf] * nb, nb);
        } else x.d2(s0, d0, r2, r1, nb);
      }
    }

    nnOutW(sp, side, bk) {
      const { W2, ACC, nb } = this.wo;
      const sum = this.wx.out(ACC + (sp * 2 + side) * nb, ACC + (sp * 2 + (side ^ 1)) * nb, W2 + bk * 2 * nb, nb, NN_QA);
      return sum / (NN_QA * NN_QB);
    }

    nnOut(sp, side, bk) {
      const nn = this.nn, H = nn.H, acc = this.acc;
      const a0 = (sp * 2 + side) * H, a1 = (sp * 2 + (side ^ 1)) * H;
      const w2 = nn.w2d, wo = bk * 2 * H, wo1 = wo + H;
      let o = 0;
      for (let j = 0; j < H; j++) {
        const x = acc[a0 + j], y = acc[a1 + j];
        if (x > 0) o += w2[wo + j] * (x < NN_QA ? x : NN_QA);
        if (y > 0) o += w2[wo1 + j] * (y < NN_QA ? y : NN_QA);
      }
      return o;
    }

    /** Rebuild the accumulators for stack slot k from the board. */
    nnRefresh(k) {
      const nn = this.nn, H = nn.H, w1 = nn.w1q, b = this.pos.board, acc = this.acc;
      for (let P = 0; P < 2; P++) {
        const o = (k * 2 + P) * H;
        for (let j = 0; j < H; j++) acc[o + j] = nn.b1q[j];
        for (let i = 0; i < 64; i++) {
          const sq = MB64[i], p = b[sq];
          if (p <= 0) continue;
          const r = NN_ROW[(P * 16 + p) * 120 + sq] * H;
          for (let j = 0; j < H; j++) acc[o + j] += w1[r + j];
        }
      }
    }

    /** acc[k+1] = acc[k] updated with the move made at stack slot k. */
    nnDelta(k) {
      const nn = this.nn, H = nn.H, w1 = nn.w1q, acc = this.acc, pos = this.pos;
      const m = pos.uMove[k];
      const src = k * 2 * H, dst = (k + 1) * 2 * H;
      if (!m) { acc.copyWithin(dst, src, src + 2 * H); return; }
      const from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, fl = m >>> 17;
      const pc = pos.uPc[k], us = pc >> 3, cap = pos.uCap[k];
      const np = promo ? (promo | (us << 3)) : pc;
      let rf = 0, rt = 0;
      if (fl & 4) {
        if (to === 97) { rf = 98; rt = 96; } else if (to === 93) { rf = 91; rt = 94; }
        else if (to === 27) { rf = 28; rt = 26; } else { rf = 21; rt = 24; }
      }
      const cs = cap ? ((fl & 2) ? to + (us === WHITE ? 10 : -10) : to) : 0;
      for (let P = 0; P < 2; P++) {
        const s0 = src + P * H, d0 = dst + P * H, base = P * 16;
        const r1 = NN_ROW[(base + pc) * 120 + from] * H, r2 = NN_ROW[(base + np) * 120 + to] * H;
        if (cap) {
          const r3 = NN_ROW[(base + cap) * 120 + cs] * H;
          for (let j = 0; j < H; j++) acc[d0 + j] = acc[s0 + j] + w1[r2 + j] - w1[r1 + j] - w1[r3 + j];
        } else if (rf) {
          const rk = ROOK | (us << 3);
          const r3 = NN_ROW[(base + rk) * 120 + rf] * H, r4 = NN_ROW[(base + rk) * 120 + rt] * H;
          for (let j = 0; j < H; j++) acc[d0 + j] = acc[s0 + j] + w1[r2 + j] - w1[r1 + j] + w1[r4 + j] - w1[r3 + j];
        } else {
          for (let j = 0; j < H; j++) acc[d0 + j] = acc[s0 + j] + w1[r2 + j] - w1[r1 + j];
        }
      }
    }

    /** Neural network score in centipawns, side to move's point of view. */
    nnScore() {
      const nn = this.nn, H = nn.H, pos = this.pos, sp = pos.sp;
      const okLo = this.accLo, okHi = this.accHi, ok = this.accOk;
      if (!(ok[sp] && okLo[sp] === pos.hlo && okHi[sp] === pos.hhi)) {
        let j = sp - 1;
        const lim = Math.max(0, sp - 16);
        while (j >= lim && !(ok[j] && okLo[j] === pos.uLo[j] && okHi[j] === pos.uHi[j])) j--;
        if (j < lim) this.nnRefresh(sp);
        else for (let k = j; k < sp; k++) {
          this.nnDelta(k);
          ok[k + 1] = 1;
          okLo[k + 1] = k + 1 < sp ? pos.uLo[k + 1] : pos.hlo;
          okHi[k + 1] = k + 1 < sp ? pos.uHi[k + 1] : pos.hhi;
        }
        ok[sp] = 1; okLo[sp] = pos.hlo; okHi[sp] = pos.hhi;
      }
      const bk = Math.min(7, pos.count >> 2);
      const o = this.nnOut(sp, pos.side, bk);
      return (o + nn.b2[bk]) * nn.scale;
    }

    evaluateNN() {
      const pos = this.pos;
      if (this.nn.residual) {
        // classic evaluation plus the network's learned correction
        const nz = this.noise;
        this.noise = 0;
        let r = this.evaluateClassic(null) + this.nnScore();
        this.noise = nz;
        if (nz) {
          const h = Math.imul(pos.hlo ^ this.noiseSeed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
          r += (h % (2 * nz + 1)) - nz;
        }
        return r | 0;
      }
      let v = this.nnScore();
      if (pos.count <= 6) {
        // mop-up: against a bare king, drive it to the edge and bring our king closer
        const b = pos.board;
        let n0 = 0, n1 = 0, m0 = 0, m1 = 0;
        for (let i = 0; i < 64; i++) {
          const p = b[MB64[i]];
          if (p <= 0 || (p & 7) === KING) continue;
          if (p >> 3) { n1++; m1 += MG_VAL[p & 7]; } else { n0++; m0 += MG_VAL[p & 7]; }
        }
        const win = n1 === 0 && m0 >= 500 ? WHITE : n0 === 0 && m1 >= 500 ? BLACK : -1;
        if (win >= 0) {
          const lk = pos.kings[win ^ 1], wk = pos.kings[win];
          const mop = 200 + CENTER[lk] * 20 + (7 - DIST[wk * 120 + lk]) * 8;
          v += pos.side === win ? mop : -mop;
        }
      }
      const st = this.style;
      if ((st.botColor === WHITE || st.botColor === BLACK) && (st.tradeBias || st.kingAttack)) {
        const b = pos.board;
        let npW = 0, npB = 0, pw = 0, pb = 0, phase = 0;
        for (let i = 0; i < 64; i++) {
          const p = b[MB64[i]];
          if (p <= 0) continue;
          const t = p & 7;
          if (t === KING) continue;
          if (t === PAWN) { if (p >> 3) pb += MG_VAL[1]; else pw += MG_VAL[1]; continue; }
          phase += PHASE_W[t];
          if (p >> 3) npB += MG_VAL[t]; else npW += MG_VAL[t];
        }
        const sgn = st.botColor === WHITE ? 1 : -1;
        const diff = npW + pw - npB - pb, ph = Math.min(24, phase);
        let adj = 0;
        if (st.tradeBias && sgn * diff >= -50) adj += st.tradeBias * ((2 * (2 * 320 + 2 * 335 + 2 * 500 + 950) - npW - npB) / 100) * 2;
        if (st.kingAttack) {
          const uk = pos.kings[st.botColor ^ 1];
          let near = 0;
          for (let i = 0; i < 64; i++) {
            const sq = MB64[i], p = b[sq];
            if (p > 0 && (p >> 3) === st.botColor && (p & 7) >= KNIGHT && (p & 7) <= QUEEN && DIST[sq * 120 + uk] <= 2) near++;
          }
          adj += near * 9 * st.kingAttack * ph / 24;
        }
        v += (pos.side === st.botColor ? 1 : -1) * adj;
      }
      this.lastNonlinear = false;
      if (this.noise) {
        const h = Math.imul(pos.hlo ^ this.noiseSeed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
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
          const attacker = b[m & 127] & 7;
          if (!((m >> 14) & 7) && SEE_VAL[attacker] > SEE_VAL[victim] && C.see(this.pos, m) < 0) s = -200000 + SEE_VAL[victim] * 10 - attacker;
          else s = 1000000 + SEE_VAL[victim] * 10 - attacker + (((m >> 14) & 7) ? 5000 : 0);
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
      const pos = this.pos, b = pos.board;
      const inCheck = ply < MAXPLY - 1 && pos.inCheck();
      const stand = inCheck ? -MATE + ply : this.evaluate();
      if (ply >= MAXPLY) return stand;
      if (!inCheck) {
        if (stand >= beta) return stand;
        if (stand > alpha) alpha = stand;
      }
      const start = ply * 256;
      const end = pos.gen(this.moveBuf, start, !inCheck);
      this.orderMoves(start, end, 0, ply);
      const us = pos.side;
      let best = inCheck ? -MATE + ply : alpha;
      for (let i = start; i < end; i++) {
        const m = this.pick(i, end);
        if (inCheck) {
          pos.make(m);
          if (pos.isAttacked(pos.kings[us], us ^ 1)) { pos.unmake(); continue; }
          const v = -this.qsearch(-beta, -alpha, ply + 1);
          pos.unmake();
          if (this.stop) return 0;
          if (v > best) best = v;
          if (v >= beta) return v;
          if (v > alpha) alpha = v;
          continue;
        }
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
      return inCheck ? best : alpha;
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

      // internal iterative reduction: no hash move means this node was never searched well
      if (!ttMove && depth >= 4) depth--;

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
      const quietsTried = this.quietBuf.subarray(ply * 64, ply * 64 + 64);
      let nQuiet = 0;
      for (let i = start; i < end; i++) {
        const m = this.pick(i, end);
        const quiet = !(m & (C.FL_CAP << 17)) && !((m >> 14) & 7);
        const ordScore = this.scoreBuf[i];
        pos.make(m);
        if (pos.isAttacked(pos.kings[us], us ^ 1)) { pos.unmake(); continue; }
        legal++;
        this.pvLen[ply + 1] = ply + 1;
        const givesCheck = pos.inCheck();
        if (legal > 1 && !inCheck && !givesCheck && best > -MATE + 1000) {
          if (futile && quiet) { pos.unmake(); continue; }
          // late move pruning: at low depth, very late quiet moves are almost never best
          if (!pvNode && quiet && depth <= 3 && legal > 4 + depth * depth * 2) { pos.unmake(); continue; }
          // SEE pruning: losing captures at low depth
          if (!pvNode && !quiet && depth <= 3 && ordScore < 0) { pos.unmake(); continue; }
        }
        if (quiet && nQuiet < 64) quietsTried[nQuiet++] = m;
        let v;
        if (legal === 1) v = -this.negamax(depth - 1, -beta, -alpha, ply + 1, true);
        else {
          let R = 0;
          if (depth >= 3 && legal > 2 && quiet && !inCheck && !givesCheck) {
            R = LMR[Math.min(depth, 63) * 64 + Math.min(legal, 63)];
            if (pvNode) R--;
            if (m === this.killers[ply * 2] || m === this.killers[ply * 2 + 1]) R--;
            if (R > depth - 2) R = depth - 2;
            if (R < 0) R = 0;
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
                const bonus = Math.min(1600, depth * depth * 16);
                const b0 = pos.board;
                for (let q = 0; q < nQuiet; q++) {
                  const qm = quietsTried[q];
                  const hi = b0[qm & 127] * 120 + ((qm >> 7) & 127);
                  const delta = qm === m ? bonus : -bonus;
                  this.history[hi] += delta - Math.trunc(this.history[hi] * Math.abs(delta) / 16384);
                }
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
      if ((opts.noise || 0) !== this.noise || (opts.noise && (opts.noiseSeed | 0) !== this.noiseSeed)) { this.evKey.fill(0); this.evLo.fill(0); }
      this.noise = opts.noise || 0;
      this.noiseSeed = opts.noiseSeed | 0;
      this.nodes = 0;
      this.stop = false;
      this.canStop = false;
      this.nodeLimit = opts.nodeLimit || 0;
      const timeMs = opts.timeMs || 1000;
      const start = Date.now();
      this.deadline = start + timeMs;
      const maxDepth = Math.min(opts.maxDepth || 64, MAXPLY - 10);
      this.killers.fill(0);
      for (let j = 0; j < this.history.length; j++) this.history[j] >>= 1;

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
            nodeLimit: msg.nodeLimit, useModel: msg.useModel, noise: msg.noise, noiseSeed: msg.noiseSeed,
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

  const api = { Engine, MATE, INF, NF, defaultParams, FEATURES: { F_MAT, F_PST, F_PASSED, F_TEMPO, F_MOB, F_KATT } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ShockerEngine = api;
})(typeof self !== 'undefined' ? self : this);
