// Small manual-test server for room-client-node.
//
//   node test-client/server.js
//   open http://localhost:4102/?room=TEST
//
// Not a game — a bare harness that implements the server half of the
// room-client protocol:
//   - 'join' with {code, role, passphrase} → ack {ok:true}
//     (first joiner creates the room with their passphrase; later
//     joiners must match it, else ack {ok:false, error:'passphrase_required'})
//   - 'state' broadcast on every join/leave, listing the connected roles
//   - 'room_deleted' broadcast when the host disconnects AND no one's left
//
// Enough to shake out RoomClient.create() + .connect() + locked-screen
// + storage behavior across page reloads and multiple tabs.

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const PORT = Number(process.env.PORT || 4102);

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// rooms: code -> { passphrase, sockets: Map<id, {role, code}> }
const rooms = new Map();

function broadcastState(code) {
  const r = rooms.get(code);
  if (!r) return;
  const roles = {};
  for (const info of r.sockets.values()) {
    roles[info.role] = (roles[info.role] || 0) + 1;
  }
  io.to(code).emit('state', {
    code,
    connected: r.sockets.size,
    roles,
    serverTime: Date.now(),
  });
}

io.on('connection', (sock) => {
  sock.on('join', (payload, ack) => {
    payload = payload || {};
    const code = String(payload.code || '').trim();
    const role = String(payload.role || '').trim() || 'player';
    const passphrase = String(payload.passphrase || '');
    if (!code) return ack && ack({ ok: false, error: 'room_not_found' });

    let room = rooms.get(code);
    if (!room) {
      // First joiner of this room code creates it. Any role may create;
      // this is a test tool. The first passphrase wins.
      room = { passphrase, sockets: new Map() };
      rooms.set(code, room);
    } else if (passphrase !== room.passphrase) {
      return ack && ack({ ok: false, error: 'passphrase_required' });
    }

    sock.join(code);
    room.sockets.set(sock.id, { role, code });
    ack && ack({ ok: true });
    broadcastState(code);
  });

  sock.on('disconnect', () => {
    for (const [code, room] of rooms) {
      if (!room.sockets.has(sock.id)) continue;
      const wasHost = room.sockets.get(sock.id).role === 'host';
      room.sockets.delete(sock.id);
      if (room.sockets.size === 0) {
        rooms.delete(code);
      } else if (wasHost) {
        // Host left and others are still here: tear the room down the
        // way the real games do, so the client-side room_deleted path
        // gets exercised too.
        io.to(code).emit('room_deleted', { code });
        for (const sid of room.sockets.keys()) {
          const s = io.sockets.sockets.get(sid);
          if (s) s.leave(code);
        }
        rooms.delete(code);
      } else {
        broadcastState(code);
      }
    }
  });
});

app.use('/room-client', express.static(path.join(__dirname, '..', 'browser')));
app.use('/', express.static(__dirname));

server.listen(PORT, () => {
  console.log(`room-client-node test harness listening on http://localhost:${PORT}`);
  console.log(`  open     http://localhost:${PORT}/?room=TEST`);
  console.log(`  2nd tab  http://localhost:${PORT}/?room=TEST`);
});
