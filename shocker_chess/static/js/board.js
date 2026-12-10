/* Shocker Chess - interactive board view (click or drag to move). */
(function (root) {
  'use strict';
  const C = root.ChessCore;
  const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };

  class BoardView {
    constructor(el, opts) {
      this.el = el;
      this.onMove = opts.onMove || (() => {});
      this.orientation = C.WHITE;
      this.interactive = false;
      this.moverColor = null;
      this.pos = null;
      this.selected = null;
      this.lastMove = null;
      this.arrows = [];
      this.marks = {};
      this.build();
    }

    build() {
      this.el.classList.add('board');
      this.el.innerHTML = '';
      this.grid = document.createElement('div');
      this.grid.className = 'board-grid';
      this.squares = {};
      for (let i = 0; i < 64; i++) {
        const d = document.createElement('div');
        d.className = 'sq';
        this.grid.appendChild(d);
      }
      this.el.appendChild(this.grid);
      this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      this.svg.setAttribute('viewBox', '0 0 8 8');
      this.svg.classList.add('arrows');
      this.el.appendChild(this.svg);
      this.promo = document.createElement('div');
      this.promo.className = 'promo hidden';
      this.el.appendChild(this.promo);
      this.grid.addEventListener('pointerdown', (e) => this.pointerDown(e));
      window.addEventListener('pointermove', (e) => this.pointerMove(e));
      window.addEventListener('pointerup', (e) => this.pointerUp(e));
      this.layout();
    }

    /** Map the 64 DOM cells to square names according to orientation. */
    layout() {
      const cells = this.grid.children;
      this.squares = {};
      for (let i = 0; i < 64; i++) {
        const r = i >> 3, f = i & 7;
        const file = this.orientation === C.WHITE ? f : 7 - f;
        const rank = this.orientation === C.WHITE ? 7 - r : r;
        const name = 'abcdefgh'[file] + (rank + 1);
        const cell = cells[i];
        cell.dataset.sq = name;
        cell.className = 'sq ' + (((file + rank) & 1) ? 'light' : 'dark');
        let coord = '';
        if (f === 0) coord += `<span class="coord rank">${rank + 1}</span>`;
        if (r === 7) coord += `<span class="coord file">${'abcdefgh'[file]}</span>`;
        cell.innerHTML = coord;
        this.squares[name] = cell;
      }
    }

    setOrientation(color) {
      if (color === this.orientation) return;
      this.orientation = color;
      this.layout();
      this.render();
    }

    setPosition(pos, lastMove) {
      this.pos = pos;
      this.lastMove = lastMove || null;
      this.selected = null;
      this.render();
    }

    setInteractive(on, color) {
      this.interactive = on;
      this.moverColor = color;
      if (!on) this.selected = null;
      this.render();
    }

    setArrows(arrows) { this.arrows = arrows || []; this.drawArrows(); }
    setMarks(marks) { this.marks = marks || {}; this.render(); }

    render() {
      if (!this.pos) return;
      const pos = this.pos;
      const legalTargets = new Set();
      if (this.selected) {
        for (const m of this.legalFrom(this.selected)) legalTargets.add(C.sqName(C.mTo(m)));
      }
      const checkSq = pos.inCheck() ? C.sqName(pos.kings[pos.side]) : null;
      for (const name in this.squares) {
        const cell = this.squares[name];
        let pieceEl = cell.querySelector('.piece');
        const pc = pos.pieceAt(name);
        if (pc) {
          if (!pieceEl) { pieceEl = document.createElement('span'); cell.appendChild(pieceEl); }
          const white = pc === pc.toUpperCase();
          pieceEl.className = 'piece ' + (white ? 'pw' : 'pb');
          pieceEl.textContent = GLYPH[pc.toLowerCase()] + '︎';
          pieceEl.dataset.p = pc;
        } else if (pieceEl) pieceEl.remove();
        cell.classList.toggle('last', !!(this.lastMove && (this.lastMove[0] === name || this.lastMove[1] === name)));
        cell.classList.toggle('sel', this.selected === name);
        cell.classList.toggle('target', legalTargets.has(name));
        cell.classList.toggle('target-cap', legalTargets.has(name) && !!pc);
        cell.classList.toggle('check', checkSq === name);
        cell.classList.remove('mark-good', 'mark-bad', 'mark-hint');
        if (this.marks[name]) cell.classList.add('mark-' + this.marks[name]);
      }
      this.drawArrows();
    }

    legalFrom(name) {
      const from = C.parseSq(name);
      return this.pos.legalMoves().filter((m) => C.mFrom(m) === from);
    }

    canMove(name) {
      if (!this.interactive || !this.pos) return false;
      const pc = this.pos.pieceAt(name);
      if (!pc) return false;
      const color = pc === pc.toUpperCase() ? C.WHITE : C.BLACK;
      return color === this.pos.side && (this.moverColor == null || color === this.moverColor);
    }

    squareFromPoint(x, y) {
      const el = document.elementFromPoint(x, y);
      const cell = el && el.closest ? el.closest('.sq') : null;
      return cell && this.grid.contains(cell) ? cell.dataset.sq : null;
    }

    pointerDown(e) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const cell = e.target.closest('.sq');
      if (!cell) return;
      const name = cell.dataset.sq;
      if (this.selected && this.selected !== name && this.tryMove(this.selected, name)) return;
      if (this.canMove(name)) {
        this.selected = name;
        this.render();
        const pieceEl = cell.querySelector('.piece');
        if (pieceEl) {
          const rect = cell.getBoundingClientRect();
          this.drag = { from: name, el: pieceEl, size: rect.width, startX: e.clientX, startY: e.clientY, moved: false };
          e.preventDefault();
        }
      } else {
        this.selected = null;
        this.render();
      }
    }

    pointerMove(e) {
      const d = this.drag;
      if (!d) return;
      if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 4) return;
      if (!d.moved) {
        d.moved = true;
        d.ghost = d.el.cloneNode(true);
        d.ghost.classList.add('ghost');
        d.ghost.style.fontSize = getComputedStyle(d.el).fontSize;
        d.ghost.style.width = d.size + 'px';
        d.ghost.style.height = d.size + 'px';
        document.body.appendChild(d.ghost);
        d.el.style.opacity = '0.25';
      }
      d.ghost.style.left = (e.clientX - d.size / 2) + 'px';
      d.ghost.style.top = (e.clientY - d.size / 2) + 'px';
    }

    pointerUp(e) {
      const d = this.drag;
      if (!d) return;
      this.drag = null;
      if (d.ghost) d.ghost.remove();
      d.el.style.opacity = '';
      if (!d.moved) return; // click-select handled in pointerDown
      const to = this.squareFromPoint(e.clientX, e.clientY);
      if (to && to !== d.from && this.tryMove(d.from, to)) return;
      this.render();
    }

    tryMove(from, to) {
      const moves = this.legalFrom(from).filter((m) => C.sqName(C.mTo(m)) === to);
      if (!this.canMove(from) || !moves.length) return false;
      this.selected = null;
      if (moves.length > 1) { // promotion
        this.askPromotion(to, (pr) => this.onMove(from + to + pr));
        this.render();
        return true;
      }
      this.onMove(this.pos.moveToUci(moves[0]));
      return true;
    }

    askPromotion(to, cb) {
      const white = this.pos.side === C.WHITE;
      this.promo.innerHTML = '';
      for (const pr of ['q', 'r', 'b', 'n']) {
        const b = document.createElement('button');
        b.className = 'piece ' + (white ? 'pw' : 'pb');
        b.textContent = GLYPH[pr] + '︎';
        b.title = { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }[pr];
        b.onclick = (e) => { e.stopPropagation(); this.promo.classList.add('hidden'); cb(pr); };
        this.promo.appendChild(b);
      }
      const cancel = document.createElement('button');
      cancel.className = 'cancel'; cancel.textContent = '✕'; cancel.title = 'Cancel';
      cancel.onclick = (e) => { e.stopPropagation(); this.promo.classList.add('hidden'); this.render(); };
      this.promo.appendChild(cancel);
      this.promo.classList.remove('hidden');
    }

    sqXY(name) {
      const f = name.charCodeAt(0) - 97, r = name.charCodeAt(1) - 49;
      const x = this.orientation === C.WHITE ? f : 7 - f;
      const y = this.orientation === C.WHITE ? 7 - r : r;
      return [x + 0.5, y + 0.5];
    }

    drawArrows() {
      const ns = 'http://www.w3.org/2000/svg';
      this.svg.innerHTML = '';
      const defs = document.createElementNS(ns, 'defs');
      this.svg.appendChild(defs);
      this.arrows.forEach((a, i) => {
        const id = 'ah' + i;
        const marker = document.createElementNS(ns, 'marker');
        marker.setAttribute('id', id);
        marker.setAttribute('viewBox', '0 0 10 10');
        marker.setAttribute('refX', '5'); marker.setAttribute('refY', '5');
        marker.setAttribute('markerWidth', '3'); marker.setAttribute('markerHeight', '3');
        marker.setAttribute('orient', 'auto-start-reverse');
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('d', 'M0,0 L10,5 L0,10 z');
        path.setAttribute('fill', a.color);
        marker.appendChild(path);
        defs.appendChild(marker);
        const [x1, y1] = this.sqXY(a.from), [x2, y2] = this.sqXY(a.to);
        const len = Math.hypot(x2 - x1, y2 - y1);
        const ex = x2 - (x2 - x1) / len * 0.3, ey = y2 - (y2 - y1) / len * 0.3;
        const line = document.createElementNS(ns, 'line');
        line.setAttribute('x1', x1); line.setAttribute('y1', y1);
        line.setAttribute('x2', ex); line.setAttribute('y2', ey);
        line.setAttribute('stroke', a.color);
        line.setAttribute('stroke-width', a.width || 0.16);
        line.setAttribute('stroke-linecap', 'round');
        line.setAttribute('opacity', a.opacity || 0.85);
        line.setAttribute('marker-end', `url(#${id})`);
        if (a.title) { const t = document.createElementNS(ns, 'title'); t.textContent = a.title; line.appendChild(t); }
        this.svg.appendChild(line);
      });
    }
  }

  root.BoardView = BoardView;
})(typeof self !== 'undefined' ? self : this);
