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
    }

    const self = {
      room: ROOM,
      socket: null,
      state: null,
      qs: qs,
      getPassphrase: getPassphrase,
      setPassphrase: setPassphrase,
      showLockedScreen: showLockedScreen,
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
              alert('Room "' + ROOM + '" does not exist. Create it from the home page.');
              window.location.href = '/';
            }
          });
        });
        sock.on('state', (s) => {
          self.state = s;
          if (onState) onState(s);
        });
        // Default: when the server tells us the room went away, alert and
        // bounce home. Every game does this, so hoist it. Opt out with
        // opts.suppressRoomDeleted: true if a game wants different handling.
        if (!opts.suppressRoomDeleted) {
          sock.on('room_deleted', () => {
            alert('Room "' + ROOM + '" was deleted.');
            window.location.href = '/';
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
