const http = require('http');
const WebSocket = require('ws');

const server = http.createServer((req, res) => {
  res.writeHead(200, {'Content-Type': 'text/plain'});
  res.end('GD server online');
});

const wss = new WebSocket.Server({server});

let nextId = 1;
const clients = new Map(); // id -> {ws,name,room,level,d}
const rooms = new Map();   // name -> {pass,host,members:Set}
const topStats = new Map(); // name -> {name,orbs,diamonds,stars,moons}

function send(ws, data) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
}
function roomList() {
  return [...rooms.entries()].map(([name, r]) => ({
    name,
    hasPass: !!r.pass,
    count: r.members.size
  }));
}
function broadcastState() {
  const players = [...clients.entries()].map(([id, p]) => ({
    id, name: p.name, room: p.room, level: p.level, d: p.d
  }));
  const list = roomList();
  for (const [id, p] of clients) {
    send(p.ws, {type: 'state', you: id, players, rooms: list});
  }
}
function leaveRoom(id) {
  const p = clients.get(id);
  if (!p || !p.room) return;
  const room = rooms.get(p.room);
  if (room) {
    room.members.delete(id);
    if (room.members.size === 0) rooms.delete(p.room);
    else if (room.host === id) room.host = [...room.members][0];
  }
  p.room = null;
}
function joinRoom(id, roomName, pass, name, create) {
  const p = clients.get(id);
  if (name) p.name = String(name).slice(0, 24);
  roomName = String(roomName || '').trim().slice(0, 32);
  if (!roomName) return send(p.ws, {type: 'error', msg: 'Нет названия комнаты'});

  if (create) {
    if (rooms.has(roomName)) return send(p.ws, {type: 'error', msg: 'Комната уже есть'});
    rooms.set(roomName, {pass: pass || '', host: id, members: new Set()});
  }
  const room = rooms.get(roomName);
  if (!room) return send(p.ws, {type: 'error', msg: 'Комнаты нет'});
  if (room.pass && room.pass !== (pass || '')) {
    return send(p.ws, {type: 'error', msg: 'Неверный пароль комнаты'});
  }
  leaveRoom(id);
  room.members.add(id);
  p.room = roomName;
  send(p.ws, {type: 'joined', room: roomName, host: room.host === id});
  broadcastState();
}

wss.on('connection', ws => {
  const id = nextId++;
  clients.set(id, {ws, name: 'Гость', room: null, level: -1, d: 0});
  broadcastState();

  ws.on('message', raw => {
    let data;
    try { data = JSON.parse(raw); } catch { return; }
    const p = clients.get(id);
    if (!p) return;

    if (data.type === 'create') return joinRoom(id, data.room, data.pass, data.name, true);
    if (data.type === 'join') return joinRoom(id, data.room, data.pass, data.name, false);

    if (data.type === 'chat') {
      if (!p.room) return;
      const room = rooms.get(p.room);
      if (!room) return;
      for (const memberId of room.members) {
        const member = clients.get(memberId);
        if (member) send(member.ws, {
          type: 'chat',
          name: p.name,
          msg: String(data.msg || '').slice(0, 200)
        });
      }
      return;
    }

    if (data.type === 'race') {
      if (!p.room) return;
      const room = rooms.get(p.room);
      if (!room || room.host !== id) return;
      for (const memberId of room.members) {
        const member = clients.get(memberId);
        if (member) send(member.ws, {type: 'race', level: data.level, by: p.name});
      }
      return;
    }

    if (data.type === 'progress') {
      if (data.name) p.name = String(data.name).slice(0, 24);
      p.level = Number(data.level);
      p.d = Number(data.d) || 0;
      broadcastState();
      return;
    }

    if (data.type === 'finish') {
      p.d = 0;
      broadcastState();
      return;
    }

    // ===== НАСТОЯЩИЙ ТОП =====
    if (data.type === 'stats') {
      const name = String(data.name || p.name || 'Гость').slice(0, 24);
      p.name = name;
      const old = topStats.get(name) || {name, orbs: 0, diamonds: 0, stars: 0, moons: 0};
      topStats.set(name, {
        name,
        orbs: Math.max(old.orbs, Number(data.orbs) || 0),
        diamonds: Math.max(old.diamonds, Number(data.diamonds) || 0),
        stars: Math.max(old.stars, Number(data.stars) || 0),
        moons: Math.max(old.moons, Number(data.moons) || 0)
      });
      return;
    }

    if (data.type === 'getTop') {
      const sort = ['orbs', 'diamonds', 'stars', 'moons'].includes(data.sort)
        ? data.sort : 'orbs';
      const rows = [...topStats.values()]
        .sort((a, b) => b[sort] - a[sort])
        .slice(0, 100);
      send(ws, {type: 'top', rows});
      return;
    }
  });

  ws.on('close', () => {
    leaveRoom(id);
    clients.delete(id);
    broadcastState();
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('GD server on port ' + PORT));
