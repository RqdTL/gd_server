const WebSocket = require('ws');
const fs = require('fs');

const PORT = process.env.PORT || 8080;
const wss = new WebSocket.Server({ port: PORT });

let DB = { users: {}, clans: {}, userLevels: [] };
try { DB = Object.assign(DB, JSON.parse(fs.readFileSync('data.json', 'utf8'))); } catch (e) {}

let saveTimer = null;
function saveDB() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.writeFileSync('data.json', JSON.stringify(DB)); } catch (e) {}
  }, 500);
}

const players = new Map(); // ws -> {id,name,room,level,d}
const rooms = new Map();   // name -> {pass, host}
let nextId = 1;

function send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function broadcast(obj) { wss.clients.forEach(ws => send(ws, obj)); }

function roomList() {
  return [...rooms.entries()].map(([name, r]) => ({
    name, hasPass: !!r.pass,
    count: [...players.values()].filter(p => p.room === name).length
  }));
}
function broadcastState() {
  broadcast({
    type: 'state',
    players: [...players.values()],
    rooms: roomList()
  });
  // каждому отдельно шлём его id
  players.forEach((p, ws) => send(ws, { type: 'state', you: p.id, players: [...players.values()], rooms: roomList() }));
}

function publicProfile(name) {
  const u = DB.users[name];
  if (!u) return null;
  const s = u.stats || {};
  const online = [...players.values()].find(p => p.name === name);
  return {
    name,
    orbs: s.orbs || 0, diamonds: s.diamonds || 0,
    stars: s.stars || 0, moons: s.moons || 0, shards: s.shards || 0,
    clan: s.clan || '', clanPrivate: !!s.clanPrivate,
    online: !!online, room: online ? online.room : null
  };
}

wss.on('connection', ws => {
  const me = { id: nextId++, name: 'Гость', room: null, level: -1, d: 0 };
  players.set(ws, me);
  broadcastState();

  ws.on('message', raw => {
    let data;
    try { data = JSON.parse(raw); } catch (e) { return; }

    // ===== АККАУНТЫ =====
    if (data.type === 'register') {
      const name = (data.name || '').trim();
      if (!name || !data.pass) return send(ws, { type: 'authError', msg: 'Введи имя и пароль' });
      if (DB.users[name]) return send(ws, { type: 'authError', msg: '❌ Такой аккаунт уже есть, нажми Войти' });
      DB.users[name] = { pass: data.pass, save: data.save || {}, stats: {} };
      me.name = name; saveDB(); broadcastState();
      return send(ws, { type: 'authOk', name, save: DB.users[name].save });
    }

    if (data.type === 'login') {
      const name = (data.name || '').trim();
      const u = DB.users[name];
      if (!u) return send(ws, { type: 'authError', msg: '❌ Нет такого аккаунта на сервере' });
      if (u.pass !== data.pass) return send(ws, { type: 'authError', msg: '❌ Неверный пароль' });
      me.name = name; broadcastState();
      return send(ws, { type: 'authOk', name, save: u.save || {} });
    }

    if (data.type === 'saveAccount') {
      const u = DB.users[data.name];
      if (u && u.pass === data.pass) { u.save = data.save; saveDB(); }
      return;
    }

    // ===== СТАТИСТИКА / ТОП / ПРОФИЛИ =====
    if (data.type === 'stats') {
      me.name = data.name || me.name;
      const u = DB.users[me.name];
      if (u) {
        u.stats = {
          orbs: data.orbs || 0, diamonds: data.diamonds || 0,
          stars: data.stars || 0, moons: data.moons || 0,
          shards: data.shards || 0,
          clan: data.clan || '', clanPrivate: !!data.clanPrivate
        };
        saveDB();
      }
      broadcastState();
    }

    if (data.type === 'getTop') {
      const sort = ['orbs', 'diamonds', 'stars', 'moons'].includes(data.sort) ? data.sort : 'orbs';
      const rows = Object.keys(DB.users)
        .map(publicProfile).filter(Boolean)
        .sort((a, b) => (b[sort] || 0) - (a[sort] || 0)).slice(0, 50);
      return send(ws, { type: 'top', rows });
    }

    if (data.type === 'getProfile') {
      const p = publicProfile(data.name);
      if (p) return send(ws, { type: 'profile', profile: p });
      return send(ws, { type: 'error', msg: 'Игрок не найден на сервере' });
    }

    // ===== УРОВНИ ИГРОКОВ =====
    if (data.type === 'getUserLevels') return send(ws, { type: 'userLevels', levels: DB.userLevels });
    if (data.type === 'publishLevel' && data.level) {
      if (!DB.userLevels.some(l => l.name === data.level.name && l.author === data.level.author)) {
        DB.userLevels.push(data.level); saveDB();
        broadcast({ type: 'newUserLevel', level: data.level });
      }
      return;
    }

    // ===== КЛАНЫ =====
    if (data.type === 'clan') {
      me.name = data.name || me.name;
      const clanName = (data.clan || '').trim();
      if (!clanName) return;
      let clan = DB.clans[clanName];
      if (!clan) {
        clan = DB.clans[clanName] = { private: !!data.private, pass: data.private ? (data.pass || '') : '', owner: me.name };
        saveDB();
      } else if (clan.private && clan.pass !== (data.pass || '')) {
        return send(ws, { type: 'clanError', msg: 'Клан 🔒 ' + clanName + ' приватный, пароль неверный' });
      }
      const u = DB.users[me.name];
      if (u) { u.stats = u.stats || {}; u.stats.clan = clanName; u.stats.clanPrivate = clan.private; saveDB(); }
      send(ws, { type: 'clanJoined', clan: clanName, private: clan.private });
      broadcastState();
      return;
    }

    if (data.type === 'clanChat') {
      broadcast({ type: 'clanChat', name: data.name, clan: data.clan, msg: String(data.msg || '').slice(0, 200) });
      return;
    }

    // ===== КОМНАТЫ / ГОНКИ =====
    if (data.type === 'create') {
      me.name = data.name || me.name;
      if (rooms.has(data.room)) return send(ws, { type: 'error', msg: 'Такая комната уже есть' });
      rooms.set(data.room, { pass: data.pass || '', host: me.id });
      me.room = data.room;
      send(ws, { type: 'joined', room: data.room, host: true });
      broadcastState();
      return;
    }

    if (data.type === 'join') {
      me.name = data.name || me.name;
      const room = rooms.get(data.room);
      if (!room) return send(ws, { type: 'error', msg: 'Такой комнаты нет' });
      if (room.pass && room.pass !== (data.pass || '')) return send(ws, { type: 'error', msg: '🔒 Неверный пароль комнаты' });
      me.room = data.room;
      send(ws, { type: 'joined', room: data.room, host: room.host === me.id });
      broadcastState();
      return;
    }

    if (data.type === 'chat') {
      if (!me.room) return;
      players.forEach((p, client) => {
        if (p.room === me.room) send(client, { type: 'chat', name: me.name, msg: String(data.msg || '').slice(0, 200) });
      });
      return;
    }

    if (data.type === 'race') {
      if (!me.room) return;
      players.forEach((p, client) => {
        if (p.room === me.room) send(client, { type: 'race', level: data.level, by: me.name });
      });
      return;
    }

    if (data.type === 'progress') {
      me.name = data.name || me.name;
      me.d = data.d || 0; me.level = data.level;
      broadcastState();
      return;
    }

    if (data.type === 'finish') { me.d = 0; broadcastState(); return; }
    if (data.type === 'friend') return;
  });

  ws.on('close', () => {
    const roomName = me.room;
    players.delete(ws);
    if (roomName && ![...players.values()].some(p => p.room === roomName)) rooms.delete(roomName);
    broadcastState();
  });
});

console.log('GD server on port', PORT);
