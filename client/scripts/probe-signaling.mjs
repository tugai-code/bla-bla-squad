import assert from 'node:assert/strict';
import { io } from 'socket.io-client';

const url = process.env.BLA_BLA_SQUAD_SIGNALING_URL ?? 'http://127.0.0.1:45820';
const code = '123456';
const clients = [];

function connect(role) {
  const socket = io(url, { transports: ['polling', 'websocket'], reconnection: false, timeout: 4000 });
  clients.push(socket);
  socket.onAny((event, payload) => console.log(role, event, JSON.stringify(payload)));
  return socket;
}

function once(socket, event, predicate = () => true, timeout = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timeout waiting for ${event}`));
    }, timeout);
    const handler = (value) => {
      if (!predicate(value)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(value);
    };
    socket.on(event, handler);
  });
}

function join(socket, role, roomCode = code) {
  socket.emit('room:join', { code: roomCode, name: role, color: '#7c6cf2', role });
}

try {
  const host = connect('host');
  const hostJoined = once(host, 'room:joined');
  join(host, 'host');
  const hostState = await hostJoined;
  assert.equal(hostState.room.participants.length, 1);

  const guest = connect('guest');
  const rejected = once(guest, 'room:error');
  join(guest, 'guest', '000000');
  assert.match(await rejected, /Неверное/);

  const guestJoined = once(guest, 'room:joined');
  const hostRoom = once(host, 'room:state', (room) => room.participants.length === 2);
  const callStart = once(host, 'call:start');
  join(guest, 'guest');
  const guestState = await guestJoined;
  assert.equal(guestState.room.participants.length, 2);
  assert.equal((await hostRoom).participants.length, 2);
  assert.equal((await callStart).initiatorId, hostState.selfId);

  const offer = once(guest, 'webrtc:offer');
  host.emit('webrtc:offer', { type: 'offer', sdp: 'v=0\\r\\n' });
  assert.equal((await offer).sdp, 'v=0\\r\\n');

  const hostProfile = once(host, 'room:state', (room) => room.participants.some((item) => item.id === guestState.selfId && item.name === 'Guest renamed'));
  const guestProfile = once(guest, 'room:state', (room) => room.participants.some((item) => item.id === guestState.selfId && item.name === 'Guest renamed'));
  guest.emit('profile:update', { name: 'Guest renamed', color: '#112233' });
  assert.equal((await hostProfile).participants.find((item) => item.id === guestState.selfId).color, '#112233');
  assert.equal((await guestProfile).participants.find((item) => item.id === guestState.selfId).name, 'Guest renamed');

  const speaking = once(host, 'room:state', (room) => room.participants.some((item) => item.id === guestState.selfId && item.speaking));
  guest.emit('voice:state', { muted: false, deafened: false, speaking: true });
  assert.equal((await speaking).participants.find((item) => item.id === guestState.selfId).speaking, true);

  const afterLeave = once(host, 'room:state', (room) => room.participants.length === 1);
  guest.emit('room:leave');
  assert.equal((await afterLeave).participants.length, 1);
  console.log('SIGNALING_PROBE_OK');
} finally {
  clients.forEach((client) => client.disconnect());
}
