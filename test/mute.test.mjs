// Muting the game: the session sends it to the bridge, and a game that connects later (Herstarten) is muted again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSession } from '../lib/session.mjs';
import { decodeMessage, encodeMessage, messageSplitter } from '../lib/variant.mjs';

/** A stand-in for the game's debugger connection: what was written to it, decoded. */
function fakeSocket() {
  const sent = [];
  const split = messageSplitter((bytes) => sent.push(decodeMessage(bytes)));
  return { sent, write: split, setNoDelay() {}, on() {}, destroy() {} };
}

const muteMessages = (socket) => socket.sent.filter((m) => m.name === 'stellar:mute').map((m) => m.data);

test('mute goes to the game and shows in its status', () => {
  const session = new GameSession('/p');
  const socket = fakeSocket();
  session.connected(socket);
  assert.equal(session.status().muted, false);
  assert.equal(session.mute(true), true);
  assert.deepEqual(muteMessages(socket), [[true]]);
  assert.equal(session.status().muted, true);
  session.mute(false);
  assert.deepEqual(muteMessages(socket), [[true], [false]]);
});

test('a game that connects later is muted again once its bridge says hello', () => {
  const session = new GameSession('/p');
  assert.equal(session.mute(true), false); // no game yet: kept for the next one
  const socket = fakeSocket();
  session.connected(socket);
  session.received(encodeMessage('stellar:hello', ['4.5', 'res://main.tscn', 0], 1).subarray(4));
  assert.deepEqual(muteMessages(socket), [[true]]);
});

test('an unmuted session tells a new game nothing', () => {
  const session = new GameSession('/p');
  const socket = fakeSocket();
  session.connected(socket);
  session.received(encodeMessage('stellar:hello', ['4.5', '', 0], 1).subarray(4));
  assert.deepEqual(muteMessages(socket), []);
});

const volumeMessages = (socket) => socket.sent.filter((m) => m.name === 'stellar:volume').map((m) => m.data);

test('the volume goes to the game, kept between 0 and 1, and shows in its status', () => {
  const session = new GameSession('/p');
  const socket = fakeSocket();
  session.connected(socket);
  assert.equal(session.status().volume, 1);
  session.setVolume(0.4);
  session.setVolume(7);
  session.setVolume(-1);
  assert.deepEqual(volumeMessages(socket), [[0.4], [1], [0]]);
  assert.equal(session.status().volume, 0);
  assert.throws(() => session.setVolume(Number.NaN), /volume/i);
});

test('a game that connects later gets the volume again, but only when it was turned down', () => {
  const session = new GameSession('/p');
  const hello = encodeMessage('stellar:hello', ['4.5', '', 0], 1).subarray(4);
  const first = fakeSocket();
  session.connected(first);
  session.received(hello);
  assert.deepEqual(volumeMessages(first), []);
  session.setVolume(0.25);
  const second = fakeSocket();
  session.connected(second);
  session.received(hello);
  assert.deepEqual(volumeMessages(second), [[0.25]]);
});
