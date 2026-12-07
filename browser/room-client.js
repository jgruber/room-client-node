/*
 * room-client — shared browser bootstrap for the Node game family.
 *
 * Call once per page, before any socket.io work:
 *
 *   window.XYZ = RoomClient.create({
 *     globalName:   'XYZ',          // attach singleton to window[globalName]
 *     storagePrefix:'xyz:pass:',    // localStorage key prefix
 *     defaultRoom:  'LOBBY',        // used when ?room= is absent
 *     accent:       '#fcbf49',      // optional override
 *     bgGradient:   '…',            // optional override
 *   });
 *
 * Returns the singleton:
 *   { room, socket, state, connect, qs, getPassphrase, setPassphrase,
 *     showLockedScreen }
 *
 * connect(role, extra, onState) opens a Socket.IO client, emits `join`
 * with { code, role, passphrase, …extra }, and either fires onState(s)
 * on each 'state' event or shows the locked-screen overlay if the join
 * is refused for a bad passphrase.
 */
(function (global) {
  // Defaults chosen as the family-wide look: trivianight's monochromatic
  // purple, gold accent. Overridable per project.
  const DEFAULT_ACCENT = '#fcbf49';
  const DEFAULT_BG     = 'linear-gradient(135deg, #2a1b55 0%, #5a3dad 50%, #2a1b55 100%)';

  function create(opts) {
    if (!opts || !opts.globalName || !opts.storagePrefix || !opts.defaultRoom) {
      throw new Error('[room-client] create() needs { globalName, storagePrefix, defaultRoom }');
    }
    const GLOBAL_NAME = opts.globalName;
    const STORAGE_PREFIX = opts.storagePrefix;
    const DEFAULT_ROOM = opts.defaultRoom;
    const ACCENT = opts.accent || DEFAULT_ACCENT;
    const BG = opts.bgGradient || DEFAULT_BG;
    const LOCK_ID = 'roomLock-' + GLOBAL_NAME;

    function qs(name, dflt) {
      const u = new URL(window.location.href);
      return u.searchParams.get(name) || dflt;
    }

    const ROOM = (qs('room', DEFAULT_ROOM) || DEFAULT_ROOM).toUpperCase();
    const PASS_KEY = STORAGE_PREFIX + ROOM;

    // Inject the shared widget CSS once per document (regardless of how
    // many games call create()).
    if (!document.getElementById('rc-shared-css')) {
      const st = document.createElement('style');
      st.id = 'rc-shared-css';
      st.textContent = `
.rc-modal-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,0.6); z-index: 10000; display: flex; align-items: center; justify-content: center; padding: 20px; }
.rc-modal { background: #1e293b; color: #f1f5f9; border-radius: 12px; padding: 24px; max-width: 420px; width: 100%; box-shadow: 0 10px 40px rgba(0,0,0,0.5); }
.rc-modal h3 { margin: 0 0 10px; }
.rc-modal p { margin: 0 0 16px; color: rgba(255,255,255,0.8); }
.rc-modal-actions { display: flex; gap: 10px; justify-content: flex-end; }
.rc-btn { padding: 10px 16px; border: 0; border-radius: 6px; font-size: 1rem; cursor: pointer; font-weight: 600; }
.rc-btn.rc-cancel { background: rgba(255,255,255,0.1); color: #f1f5f9; }
.rc-btn.rc-primary { background: ${ACCENT}; color: #211a04; }
.rc-btn.rc-danger { background: #dc2626; color: #fff; }
.rc-banner { position: fixed; top: 0; left: 0; right: 0; background: #0f766e; color: #ecfeff; padding: 10px 16px; text-align: center; font-size: 0.95rem; z-index: 9999; transform: translateY(-110%); transition: transform 240ms ease-out; }
.rc-banner.rc-show { transform: translateY(0); }
.rc-banner-err { background: #991b1b; }
.rc-reconnect-chip { position: fixed; top: 10px; right: 12px; background: #92400e; color: #fef3c7; padding: 6px 12px; border-radius: 999px; font-size: 0.85rem; z-index: 9998; border: 1px solid rgba(255,255,255,0.15); }
`;
      document.head.appendChild(st);
    }

    function getPassphrase() {
      try { return localStorage.getItem(PASS_KEY) || ''; } catch (_) { return ''; }
    }
    function setPassphrase(v) {
      try {
        if (v) localStorage.setItem(PASS_KEY, v);
        else localStorage.removeItem(PASS_KEY);
      } catch (_) {}
    }

    // Absorb ?pass= from the URL (QR codes set this) so the user isn't
    // prompted, then strip the param so the secret doesn't stick around
    // in history or referrers.
    (function absorbPassphraseFromUrl() {
      const u = new URL(window.location.href);
      const fromUrl = u.searchParams.get('pass');
      if (fromUrl) {
        setPassphrase(fromUrl);
        u.searchParams.delete('pass');
        history.replaceState(null, '', u.toString());
      }
    })();

    // Prefer the themed modalAlert the host game loaded, fall back to the
    // browser's native alert if the game page didn't bring modals.js in.
    function notifyAndGoHome(message, title) {
      const go = () => { window.location.href = '/'; };
      if (typeof window.modalAlert === 'function') {
        window.modalAlert(message, { title: title || 'Notice' }).then(go, go);
      } else {
        alert(message);
        go();
      }
    }

    function showLockedScreen(errorText) {
      // Avoid stacking overlays on repeated failures.
      const existing = document.getElementById(LOCK_ID);
      if (existing) existing.remove();

      const overlay = document.createElement('div');
      overlay.id = LOCK_ID;
      overlay.setAttribute('role', 'dialog');
      Object.assign(overlay.style, {
        position: 'fixed', inset: '0', zIndex: '9999',
        background: BG,
        color: '#f1f1f1',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '24px',
      });
      // No <form>; plain type="text" input with a non-password name
      // intentionally dodges Chrome's "Save password?" prompt — these
      // are shared room passphrases, not personal credentials.
      overlay.innerHTML =
        '<div style="max-width:420px;width:100%;background:rgba(0,0,0,0.25);border:1px solid rgba(255,255,255,0.18);border-radius:14px;padding:28px;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,0.35);">' +
        '  <h2 style="margin-top:0">Room &ldquo;' + ROOM + '&rdquo; is locked</h2>' +
        '  <p data-role="msg" style="margin:8px 0 18px;color:rgba(255,255,255,0.85)">Enter the passphrase to join.</p>' +
        '  <div style="display:flex;flex-direction:column;gap:10px">' +
        '    <input data-role="input" name="joinSecret" type="text" autocomplete="off" data-lpignore="true" data-1p-ignore="true" data-form-type="other" placeholder="passphrase" style="padding:10px 12px;font-size:1rem;border-radius:6px;border:1px solid rgba(255,255,255,0.3);background:rgba(0,0,0,0.3);color:#fff" />' +
        '    <button data-role="submit" type="button" style="padding:10px 16px;font-size:1rem;background:' + ACCENT + ';color:#211a04;border:none;border-radius:6px;font-weight:700;cursor:pointer">Unlock</button>' +
        '  </div>' +
        '  <p style="margin-top:14px"><a href="/" style="color:' + ACCENT + '">&larr; back to room picker</a></p>' +
        '</div>';
      document.body.appendChild(overlay);
      const input = overlay.querySelector('[data-role=input]');
      const msg = overlay.querySelector('[data-role=msg]');
      if (errorText) msg.textContent = errorText;
      input.focus();
      function submit() {
        const val = input.value;
        if (!val) return;
        setPassphrase(val);
        overlay.remove();
        window.location.reload();
      }
      overlay.querySelector('[data-role=submit]').addEventListener('click', submit);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submit(); }
      });
      // Click on the backdrop (outside the card) returns to the room picker,
      // matching the "back to room picker" link inside. Escape does the same.
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) window.location.href = '/';
      });
      document.addEventListener('keydown', function onKey(e) {
        if (!document.getElementById(LOCK_ID)) {
          document.removeEventListener('keydown', onKey);
          return;
        }
        if (e.key === 'Escape') { e.preventDefault(); window.location.href = '/'; }
      });
    }

    const self = {
      room: ROOM,
      socket: null,
      state: null,
      qs: qs,
      getPassphrase: getPassphrase,
      setPassphrase: setPassphrase,
      showLockedScreen: showLockedScreen,

      // Shared confirm modal. All games use the same look. Returns a
      // Promise<bool>. Options: title, body, okLabel, cancelLabel, danger.
      confirmModal(o) {
        o = o || {};
        return new Promise((resolve) => {
          const back = document.createElement('div');
          back.className = 'rc-modal-backdrop';
          back.innerHTML =
            '<div class="rc-modal">'
            + '<h3>' + (o.title || 'Are you sure?') + '</h3>'
            + (o.body ? '<p>' + o.body + '</p>' : '')
            + '<div class="rc-modal-actions">'
            + '<button class="rc-btn rc-cancel">' + (o.cancelLabel || 'Cancel') + '</button>'
            + '<button class="rc-btn ' + (o.danger ? 'rc-danger' : 'rc-primary') + ' rc-ok">'
            +   (o.okLabel || 'OK') + '</button>'
            + '</div></div>';
          document.body.appendChild(back);
          function done(v) { back.remove(); resolve(v); }
          back.querySelector('.rc-cancel').addEventListener('click', () => done(false));
          back.querySelector('.rc-ok').addEventListener('click', () => done(true));
          back.addEventListener('click', (e) => { if (e.target === back) done(false); });
        });
      },

      // Transient error / info banner at the top of the viewport. Fades
      // after ttlMs (default 3 s). Multiple calls replace the previous
      // banner rather than stack.
      banner(msg, opts) {
        opts = opts || {};
        let el = document.getElementById('rc-banner-' + GLOBAL_NAME);
        if (!el) {
          el = document.createElement('div');
          el.id = 'rc-banner-' + GLOBAL_NAME;
          el.className = 'rc-banner';
          document.body.appendChild(el);
        }
        el.textContent = msg || '';
        el.className = 'rc-banner' + (opts.kind === 'error' ? ' rc-banner-err' : '');
        el.classList.add('rc-show');
        clearTimeout(el._t);
        el._t = setTimeout(() => el.classList.remove('rc-show'), opts.ttlMs || 3000);
      },

      // Title flash + tab-icon marker for "your turn". Call with (true)
      // when it's the user's turn and the tab isn't visible; (false) to
      // clear. Safe to call repeatedly — it diffs against the current
      // title / favicon.
      yourTurnBadge(on) {
        const PREFIX = '🔔 ';
        const base = self._ytBaseTitle || (self._ytBaseTitle = document.title.replace(/^🔔\s*/, ''));
        if (on && !document.hidden) {
          // Reset if the tab became visible since we last flagged.
          document.title = base;
          return;
        }
        if (on) {
          if (!document.title.startsWith(PREFIX)) document.title = PREFIX + base;
        } else {
          document.title = base;
        }
      },

      connect(role, extra, onState) {
        // Expect global `io` (socket.io-client) to be loaded by the page.
        if (typeof io !== 'function') {
          throw new Error('[room-client] socket.io-client not loaded — include /socket.io/socket.io.js before calling connect()');
        }
        const sock = io();
        self.socket = sock;
        sock.on('connect', () => {
          const payload = Object.assign(
            { code: ROOM, role: role, passphrase: getPassphrase() },
            extra || {}
          );
          sock.emit('join', payload, (reply) => {
            // Server either acks ok (nothing to do here — state events
            // will flow) or returns { ok:false, error:'...' } which we
            // handle below.
            if (!reply || reply.ok !== false) return;
            if (reply.error === 'passphrase_required') {
              setPassphrase('');
              showLockedScreen('Wrong passphrase. Try again.');
            } else if (reply.error === 'room_not_found') {
              setPassphrase('');
              notifyAndGoHome('Room "' + ROOM + '" does not exist. Create it from the home page.', 'Room missing');
            }
          });
        });
        sock.on('state', (s) => {
          self.state = s;
          if (onState) onState(s);
        });
        // Reconnect chip: a small fixed-position indicator top-right that
        // appears on disconnect and clears on reconnect. Opted in by games
        // that never installed one themselves — jparty already has its own,
        // so we check for an existing "reconnect-chip" element and keep
        // out of its way.
        if (!document.getElementById('rc-reconnect-chip') && !document.querySelector('.reconnect-chip')) {
          const chip = document.createElement('div');
          chip.id = 'rc-reconnect-chip';
          chip.className = 'rc-reconnect-chip';
          chip.textContent = '⚠ Disconnected — retrying…';
          chip.hidden = true;
          document.body.appendChild(chip);
          sock.on('disconnect', () => { chip.hidden = false; });
          sock.on('connect', () => { chip.hidden = true; });
        }
        // Default: when the server tells us the room went away, alert and
        // bounce home. Every game does this, so hoist it. Opt out with
        // opts.suppressRoomDeleted: true if a game wants different handling.
        if (!opts.suppressRoomDeleted) {
          sock.on('room_deleted', () => {
            notifyAndGoHome('Room "' + ROOM + '" was deleted.', 'Room deleted');
          });
        }
        return sock;
      },
    };

    global[GLOBAL_NAME] = self;
    return self;
  }

  global.RoomClient = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
