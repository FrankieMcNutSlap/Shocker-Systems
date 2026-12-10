/* Shocker Chess - profile persistence: local server (~/.shocker-chess) with localStorage fallback. */
(function (root) {
  'use strict';
  const LS_KEY = 'shocker-chess-profile';
  const Storage = {
    mode: 'local',
    _timer: null,
    _pending: null,
    async load() {
      try {
        const r = await fetch('api/profile', { cache: 'no-store' });
        if (r.ok) {
          this.mode = 'server';
          const data = await r.json();
          return data && Object.keys(data).length ? data : null;
        }
      } catch (e) { /* opened from file:// or server down */ }
      this.mode = 'local';
      try { return JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { return null; }
    },
    save(profile, immediate) {
      this._pending = profile;
      clearTimeout(this._timer);
      if (immediate) return this.flush();
      this._timer = setTimeout(() => this.flush(), 400);
      return Promise.resolve();
    },
    async flush() {
      const profile = this._pending;
      if (!profile) return;
      this._pending = null;
      const body = JSON.stringify(profile);
      if (this.mode === 'server') {
        try {
          const r = await fetch('api/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body });
          if (r.ok) return;
        } catch (e) { /* fall through */ }
      }
      try { localStorage.setItem(LS_KEY, body); } catch (e) { console.warn('Could not save profile', e); }
    },
    where() {
      return this.mode === 'server' ? 'Saved on this computer (~/.shocker-chess/profile.json)' : 'Saved in this browser (localStorage)';
    },
  };
  root.ShockerStorage = Storage;
})(typeof self !== 'undefined' ? self : this);
