/* Shocker Chess - profile persistence for the hosted (phone) build.
 * Saved in this browser (localStorage) and, when available, in a private per-user record on the
 * Claude account, so progress survives clearing the browser and follows you between devices. */
(function (root) {
  'use strict';
  const LS_KEY = 'shocker-chess-profile';
  const MAX_CLOUD = 900000; // characters; larger profiles stay in the browser only
  const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);
  const Storage = {
    mode: 'local',
    cloud: null, // { ref } once the account record is reachable
    tooBig: false,
    _timer: null,
    _pending: null,
    async _cloudRef() {
      if (this.cloud) return this.cloud.ref;
      if (!root.claude || !root.claude.use) return null;
      const [db, user] = await Promise.all([root.claude.use('db'), root.claude.use('user')]);
      if (!db || !user) return null;
      const id = await user.id();
      if (!id) return null;
      this.cloud = { ref: db.doc('data/users/' + id + '/shocker/profile') };
      return this.cloud.ref;
    },
    async load() {
      let local = null;
      try { local = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { local = null; }
      let remote = null;
      try {
        const ref = await withTimeout(this._cloudRef(), 8000);
        if (ref) {
          const snap = await withTimeout(ref.get(), 8000);
          if (snap) {
            this.mode = 'cloud';
            if (snap.exists) remote = JSON.parse(snap.data().json || 'null');
          }
        }
      } catch (e) { /* stay local */ }
      // keep whichever copy has more games on it
      const n = (p) => (p && Array.isArray(p.games) ? p.games.length : -1);
      return n(remote) > n(local) ? remote : local;
    },
    save(profile, immediate) {
      this._pending = profile;
      clearTimeout(this._timer);
      if (immediate) return this.flush();
      this._timer = setTimeout(() => this.flush(), 800);
      return Promise.resolve();
    },
    async flush() {
      const profile = this._pending;
      if (!profile) return;
      this._pending = null;
      const body = JSON.stringify(profile);
      try { localStorage.setItem(LS_KEY, body); } catch (e) { /* may be unavailable */ }
      if (this.mode !== 'cloud' || !this.cloud) return;
      this.tooBig = body.length > MAX_CLOUD;
      if (this.tooBig) return;
      try { await this.cloud.ref.set({ json: body, savedAt: Date.now() }); } catch (e) { console.warn('Cloud save failed', e); }
    },
    where() {
      if (this.mode === 'cloud') return this.tooBig ? 'Saved in this browser (profile too large for account sync)' : 'Saved to your Claude account and this browser';
      return 'Saved in this browser (localStorage)';
    },
  };
  root.ShockerStorage = Storage;
})(typeof self !== 'undefined' ? self : this);
