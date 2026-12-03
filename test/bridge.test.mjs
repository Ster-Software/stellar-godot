// The bridge's parts that run without Godot: the debugger's Variant format, the start command, keys, the game's size,
// the check's reading of Godot's output and the scene tree as text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector2i, decode, decodeMessage, encode, encodeMessage, messageSplitter } from '../lib/variant.mjs';
import { bridgeCommand } from '../shared/scenes.js';
import { godotKey, typedText } from '../shared/keys.js';
import { MAX_SIDE, fitPicture, gameSize } from '../shared/size.js';
import { parseCheckOutput } from '../lib/check.mjs';
import { treeLines } from '../lib/tree.mjs';

test('Variants go there and back as Godot writes them', () => {
  const value = [null, true, false, 7, -3, 2 ** 40, 1.5, 'héllo', Buffer.from([1, 2, 3]), ['nested', 1]];
  assert.deepEqual(decode(encode(value)), value);
  assert.deepEqual(decode(encode(new Vector2i(600, 1300))), { x: 600, y: 1300 });
  // A string is its length, its UTF-8 bytes, padded to 4: Godot's own bytes for "ab".
  assert.deepEqual([...encode('ab')], [4, 0, 0, 0, 2, 0, 0, 0, 97, 98, 0, 0]);
  assert.throws(() => encode({ a: 1 }), /Variant/);
});

test('debugger messages are framed with their length and split however they arrive', () => {
  const one = encodeMessage('stellar:stream', [30], 1);
  const two = encodeMessage('continue', [], 5);
  const got = [];
  const split = messageSplitter((bytes) => got.push(decodeMessage(bytes)));
  const all = Buffer.concat([one, two]);
  split(all.subarray(0, 7));
  split(all.subarray(7, one.length + 3));
  split(all.subarray(one.length + 3));
  assert.deepEqual(got, [
    { name: 'stellar:stream', thread: 1, data: [30] },
    { name: 'continue', thread: 5, data: [] },
  ]);
});

test('a message with a type the codec does not read still gives its name and thread', () => {
  const body = Buffer.concat([encode(['performance:profile_frame', 1]).subarray(0, 4), Buffer.from([3, 0, 0, 0]),
    encode('performance:profile_frame'), encode(1), Buffer.from([99, 0, 0, 0])]);
  assert.deepEqual(decodeMessage(body), { name: 'performance:profile_frame', thread: 1, data: null });
});

test('the game starts with the bridge, embedded in the panel or in a window', () => {
  assert.equal(
    bridgeCommand('/opt/homebrew/bin/godot', { bridge: '/ext/bridge/stellar_bridge.gd', port: 6010 }),
    '/opt/homebrew/bin/godot --path . --embedded --remote-debug tcp://127.0.0.1:6010 --script "/ext/bridge/stellar_bridge.gd"',
  );
  assert.equal(
    bridgeCommand('/Apps/My Godot/Godot', { bridge: '/b.gd', port: 1, scene: 'res://levels/a b.tscn', embedded: false }),
    '"/Apps/My Godot/Godot" --path . --remote-debug tcp://127.0.0.1:1 --script "/b.gd" -- "--stellar-scene=res://levels/a b.tscn"',
  );
  assert.match(bridgeCommand('godot', { bridge: '/x/$HOME.gd', port: 2 }), /--script "\/x\/\\\$HOME\.gd"/);
});

test('keys go to Godot by their place on the keyboard', () => {
  assert.equal(godotKey({ code: 'KeyW', key: 'w' }), 'W');
  assert.equal(godotKey({ code: 'KeyQ', key: 'a' }), 'Q'); // AZERTY: the key where Q is
  assert.equal(godotKey({ code: 'ArrowLeft', key: 'ArrowLeft' }), 'Left');
  assert.equal(godotKey({ code: 'Space', key: ' ' }), 'Space');
  assert.equal(godotKey({ code: 'Digit3', key: '#' }), '3');
  assert.equal(godotKey({ code: 'Numpad7', key: '7' }), 'Kp 7');
  assert.equal(godotKey({ code: 'ShiftRight', key: 'Shift' }), 'Shift');
  assert.equal(godotKey({ code: 'F5', key: 'F5' }), 'F5');
  assert.equal(godotKey({ code: 'Quote', key: "'" }), 'Apostrophe');
  assert.equal(godotKey({ code: 'MediaPlayPause', key: 'MediaPlayPause' }), null);
  assert.equal(typedText({ key: 'é' }), 'é');
  assert.equal(typedText({ key: 'Enter' }), '');
});

test('the game takes the panel\'s whole box at the screen\'s pixel ratio', () => {
  assert.deepEqual(gameSize({ width: 500, height: 300 }, 2), { width: 1000, height: 600 });
  assert.deepEqual(gameSize({ width: 500, height: 300 }, 3), { width: 1000, height: 600 });
  assert.deepEqual(gameSize({ width: 500, height: 300 }, 0.5), { width: 500, height: 300 });
  assert.deepEqual(gameSize({ width: 2000, height: 1000 }, 2), { width: MAX_SIDE, height: 1024 });
  assert.equal(gameSize({ width: 40, height: 300 }, 1), null);
});

test("fitted, the game keeps the project's size and its picture fits the panel with its proportions", () => {
  assert.deepEqual(gameSize({ width: 400, height: 300 }, 2, { width: 827, height: 1792 }), { width: 827, height: 1792 });
  assert.deepEqual(gameSize({ width: 0, height: 0 }, 1, { width: 3840, height: 2160 }), { width: MAX_SIDE, height: 1152 });
  assert.deepEqual(fitPicture({ width: 800, height: 600 }, { width: 1600, height: 900 }), { width: 800, height: 450 });
  assert.deepEqual(fitPicture({ width: 800, height: 600 }, { width: 827, height: 1792 }), { width: 276, height: 600 });
  assert.equal(fitPicture({ width: 0, height: 600 }, { width: 10, height: 10 }), null);
});

test("the check reads Godot's errors with their file and line, each once", () => {
  const output = [
    'SCRIPT ERROR: Parse Error: Expected expression as the function argument.',
    '          at: GDScript::reload (res://broken.gd:4)',
    'ERROR: Failed to load script "res://broken.gd" with error "Parse error".',
    '   at: load (modules/gdscript/gdscript_resource_format.cpp:46)',
    'ERROR: res://fx.tscn:170 - Parse Error: [ext_resource] referenced non-existent resource at: res://gone.tscn.',
    'ERROR: res://fx.tscn:170 - Parse Error: [ext_resource] referenced non-existent resource at: res://gone.tscn.',
    'STELLAR-CHECK failed: res://fx.tscn',
    'STELLAR-CHECK failed: res://other.tscn',
    'STELLAR-CHECK checked=12 failed=2',
  ].join('\n');
  assert.deepEqual(parseCheckOutput(output), {
    checked: 12,
    errors: [
      { file: 'res://broken.gd', line: 4, message: 'Parse Error: Expected expression as the function argument.' },
      { file: 'res://fx.tscn', line: 170, message: 'Parse Error: [ext_resource] referenced non-existent resource at: res://gone.tscn.' },
      { file: 'res://other.tscn', line: null, message: 'Laadt niet (zie de fouten van wat het gebruikt).' },
    ],
  });
});

test('the scene tree reads as indented lines with where things are', () => {
  const tree = {
    name: 'root', type: 'Window', children: [
      { name: 'Menu', type: 'Control', rect: [0, 0, 600, 1300], script: 'res://menu.gd', children: [
        { name: 'Play', type: 'Button', text: 'PLAY', rect: [140, 1060, 320, 90] },
        { name: 'Shop', type: 'Control', rect: [-600, 0, 600, 1300], offscreen: true },
      ] },
      { name: 'Hero', type: 'CharacterBody2D', at: [300, 650] },
    ],
  };
  assert.deepEqual(treeLines(tree), [
    'root (Window)',
    '  Menu (Control) [0,0 600×1300] res://menu.gd',
    '    Play (Button) "PLAY" [140,1060 320×90]',
    '    Shop (Control) [-600,0 600×1300] offscreen',
    '  Hero (CharacterBody2D) at 300,650',
  ]);
});

test("the session follows the game's mouse capture and the picture's size", async () => {
  const { GameSession } = await import('../lib/session.mjs');
  const session = new GameSession('/project');
  const sent = [];
  session.socket = { write: (bytes) => sent.push(decodeMessage(bytes.subarray(4))), destroy() {} };
  let changes = 0;
  session.on('change', () => { changes += 1; });
  const from = (name, data) => session.received(encodeMessage(name, data, 1).subarray(4));
  from('stellar:mouse', [2]);
  assert.equal(session.status().captured, true);
  from('stellar:frame', [Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 640, 360]);
  assert.deepEqual([session.status().width, session.status().height], [640, 360]);
  from('stellar:frame', [Buffer.from([0xff, 0xd8]), 800, 450]);
  assert.deepEqual([session.status().width, session.status().height], [800, 450]);
  from('stellar:mouse', [0]);
  assert.equal(session.status().captured, false);
  assert.equal(changes, 2);
  // Each frame is acknowledged, so the next one comes; a break carries on in its own thread.
  assert.deepEqual(sent.map((m) => m.name), ['stellar:ack', 'stellar:ack']);
  session.received(encodeMessage('debug_enter', [false, 'assert'], 7).subarray(4));
  assert.deepEqual(sent.at(-1), { name: 'continue', thread: 7, data: [] });
  session.motion(3, -2);
  assert.deepEqual(sent.at(-1), { name: 'stellar:motion', thread: 1, data: [3, -2] });
});

test('a game is ended by its process (Godot ignores Ctrl-C with the debugger on): SIGTERM, SIGKILL when it stays', async () => {
  const { GameSession } = await import('../lib/session.mjs');
  const signals = [];
  const fake = (stays) => {
    let alive = true;
    return (pid, signal) => {
      signals.push([pid, signal]);
      if (signal === 0 && !alive) throw new Error('ESRCH');
      if (signal === 'SIGTERM' && !stays) alive = false;
      if (signal === 'SIGKILL') alive = false;
      return true;
    };
  };
  const session = new GameSession('/p');
  session.pid = 4242;
  assert.equal(await session.end({ kill: fake(false) }), true);
  assert.deepEqual(signals.filter(([, s]) => s), [[4242, 'SIGTERM']]);
  assert.equal(await session.end({ kill: fake(false) }), false); // ended once
  signals.length = 0;
  session.pid = 7;
  assert.equal(await session.end({ kill: fake(true), timeout: 120 }), true);
  assert.deepEqual(signals.filter(([, s]) => s), [[7, 'SIGTERM'], [7, 'SIGKILL']]);
});

test('the picture server keeps one connection per game: the newest', async () => {
  const http = await import('node:http');
  const { sessionFor, closeAll } = await import('../lib/session.mjs');
  const { startStreamServer } = await import('../lib/stream.mjs');
  const root = `/tmp/stream-test-${process.pid}`;
  const session = await sessionFor(root);
  const server = await startStreamServer();
  const open = () => new Promise((resolve) => {
    const req = http.get(server.url(root), (res) => {
      const conn = { ended: false, req };
      res.on('end', () => { conn.ended = true; });
      res.on('close', () => { conn.ended = true; });
      res.resume();
      resolve(conn);
    });
  });
  const settle = () => new Promise((resolve) => { setTimeout(resolve, 50); });
  const first = await open();
  const second = await open();
  await settle();
  assert.equal(first.ended, true);
  assert.equal(second.ended, false);
  assert.equal(session.watchers, 1);
  second.req.destroy();
  await settle();
  assert.equal(server.watched(session), false);
  assert.equal(session.watchers, 0);
  await server.close();
  await closeAll();
});
