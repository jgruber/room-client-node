# room-client-node

The Node implementation of `room-client`: shared client-side bootstrap
used by every Node game in this workspace (gametools, boggle,
picturethis, showmedonttellme, trivianight, wheeloffortune).

The browser JS is implementation-agnostic — a future `room-client-python`
sibling can serve the same client at the same URL (`/room-client/…`)
so a Python game picks up the shared join/lock flow without porting.

Private package — `file:` installs only, no npm.

## What it does

Each game page loads `room-client.js` before `socket.io.js` and calls
`RoomClient.create({…})` once. From that call the module:

- Reads the room code from `?room=` (uppercased)
- Reads the per-room passphrase from localStorage under
  `<storagePrefix><ROOM>`
- Absorbs any `?pass=XYZ` from the URL into localStorage, then strips
  the param from the address bar so the secret doesn't persist in
  history or referrer headers
- Exposes `connect(role, extra, onState)` that opens the Socket.IO
  client, emits `join`, and either fires `onState` on every state
  update or shows a locked-screen overlay prompting for the passphrase
- Exposes `getPassphrase()` / `setPassphrase(v)` / `qs(name, dflt)` /
  `showLockedScreen(msg)` for the few pages that need them directly

The locked-screen is a single HTML overlay with a passphrase input and
an unlock button. Styling is driven by `opts.accent` and
`opts.bgGradient`, both of which have usable defaults.

## Defaults

- Background gradient: `linear-gradient(135deg, #2a1b55 0%, #5a3dad 50%, #2a1b55 100%)`
- Accent: `#fcbf49`

Monochromatic purple with gold accents reads as "game show," pairs
well with every current game's main theme, and is explicitly what the
user prefers across the family.

## Usage

```html
<script src="/room-client/room-client.js"></script>
<script src="/socket.io/socket.io.js"></script>
<script>
  // Creates the singleton and attaches it to window[globalName].
  window.WOF = RoomClient.create({
    globalName:   'WOF',          // attach the singleton here
    storagePrefix:'wof:pass:',    // localStorage key prefix
    defaultRoom:  'WHEEL',        // used when ?room= is absent
    // Optional:
    // accent:     '#e9c46a',
    // bgGradient: 'linear-gradient(135deg, #0f3b7a 0%, #1e5bb0 50%, #0f3b7a 100%)',
  });
</script>
```

Each consuming page then does:

```js
const sock = WOF.connect('board', null, (state) => { ... });
// sock is a plain socket.io-client instance — bind extra events as
// needed (room_deleted, submission:private, etc.)
```

## Non-goals

- Server-side rooms / REST API — that's the next package (`game-room`)
- Any game-specific state (judge settings, team palette, pack loader)
  — those stay in each game's own glue

## Serving

Add in each game's `server.js`:

```js
app.use('/room-client', express.static(
  path.join(__dirname, 'node_modules/room-client-node/browser')
));
```
