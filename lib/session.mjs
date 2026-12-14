// One project's link with its running game: a local TCP server that the game's remote debugger connects to (the
// game is started with --remote-debug tcp://127.0.0.1:<port>, see shared/scenes.js). It stands in for the Godot
// editor's debugger: never lets the game stop at an error or breakpoint, and talks to the bridge (bridge/
// stellar_bridge.gd) in the game: frames for the panel, screenshots, the scene tree, touches and keys. The server
// stays for the project, so Herstarten (the same command, the same port) connects again.
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { Vector2i, decodeMessage, encodeMessage, messageSplitter } from './variant.mjs';

const HOST = '127.0.0.1';
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_ERRORS = 50;
/** Frames per second while someone watches. */
export const STREAM_FPS = 30;
const MOUSE_MODE_CAPTURED = 2;
const END_TIMEOUT_MS = 3000;
const END_POLL_MS = 50;

export class GameSession extends EventEmitter {
  constructor(root) {
    super();
    this.root = root;
    this.server = null;
    this.port = 0;
    this.socket = null;
    this.thread = 1;
    this.version = '';
    this.scene = '';
    this.frame = null; // { jpeg, width, height }
    this.pid = 0; // the game's process, to end it: with the debugger connected Godot ignores Ctrl-C
    this.mouseMode = 0; // Godot's Input.MouseMode: 0 visible, 1 hidden, 2 captured, 3 confined, 4 confined hidden
    this.generation = 0; // goes up with each game that connects
    this.errors = [];
    this.requests = new Map();
    this.nextRequest = 1;
    this.watchers = 0;
    this.size = null;
    this.muted = false; // kept for the next game too, as `size`
    this.volume = 1; // 0–1 on top of the game's own Master volume; kept for the next game too
  }

  /** Listens on a free port (once); the port the game's --remote-debug needs. */
  async listen() {
    if (this.server) return this.port;
    this.server = net.createServer((socket) => this.connected(socket));
    await new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, HOST, () => { this.server.off('error', reject); resolve(); });
    });
    this.port = this.server.address().port;
    return this.port;
  }

  /** Whether a game is connected now. */
  get live() {
    return Boolean(this.socket);
  }

  connected(socket) {
    this.socket?.destroy();
    this.socket = socket;
    this.frame = null;
    this.mouseMode = 0;
    this.errors = [];
    this.version = '';
    this.scene = '';
    this.generation += 1;
    socket.setNoDelay(true);
    socket.on('data', messageSplitter((bytes) => this.received(bytes)));
    socket.on('error', () => {});
    const generation = this.generation;
    socket.on('close', () => {
      // This game ended (stopped, quit, crashed): whoever started it knows it no longer runs.
      this.emit('ended', generation);
      if (this.socket !== socket) return;
      this.socket = null;
      for (const { reject } of this.requests.values()) reject(new Error('Het spel is gestopt.'));
      this.requests.clear();
      this.emit('change');
    });
    // As the editor does with its "ignore errors" and "skip breakpoints" switches on: the game never waits for us.
    this.send('set_ignore_error_breaks', [true]);
    this.send('set_skip_breakpoints', [true]);
    this.emit('change');
  }

  received(bytes) {
    let message;
    try {
      message = decodeMessage(bytes);
    } catch {
      return;
    }
    const { name, thread, data } = message;
    if (name === 'debug_enter') {
      // A break anyway (an assert, a breakpoint() call): carry on, in the thread that stopped.
      this.send('continue', [], thread);
      return;
    }
    if (name === 'error' && Array.isArray(data)) this.addError(data);
    if (!name.startsWith('stellar:')) return;
    this.thread = thread;
    this.fromBridge(name.slice('stellar:'.length), data || []);
  }

  /** An engine error ([…, source file, line, function, message, …]) kept for the agent's logs. */
  addError(data) {
    const strings = data.filter((d) => typeof d === 'string' && d);
    if (!strings.length) return;
    this.errors = [...this.errors, { at: new Date().toISOString(), text: strings.join(' · ') }].slice(-MAX_ERRORS);
  }

  fromBridge(name, data) {
    if (name === 'hello') {
      [this.version = '', this.scene = '', this.pid = 0] = data;
      if (this.watchers) this.send('stellar:stream', [STREAM_FPS]);
      if (this.size) this.resize(this.size.width, this.size.height);
      if (this.muted) this.send('stellar:mute', [true]);
      if (this.volume < 1) this.send('stellar:volume', [this.volume]);
      this.emit('change');
    } else if (name === 'mouse') {
      // The game wants the mouse captured (Input.MOUSE_MODE_CAPTURED) or free again: the panel locks the pointer.
      this.mouseMode = Number(data[0]) || 0;
      this.emit('change');
    } else if (name === 'frame') {
      const [jpeg, width, height] = data;
      this.frame = { jpeg, width, height };
      this.send('stellar:ack', []);
      this.emit('frame', this.frame);
    } else if (name === 'reply') {
      const [id, ...rest] = data;
      const pending = this.requests.get(id);
      if (!pending) return;
      this.requests.delete(id);
      clearTimeout(pending.timer);
      pending.resolve(rest);
    }
  }

  /** Sends message `name` to the game; false when none is connected. */
  send(name, data = [], thread = this.thread) {
    if (!this.socket) return false;
    this.socket.write(encodeMessage(name, data, thread));
    return true;
  }

  /** Asks the bridge something it answers with a reply: what follows the request's id. */
  request(name, args = []) {
    if (!this.socket) return Promise.reject(new Error('Er draait geen spel. Start het eerst.'));
    const id = this.nextRequest++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.requests.delete(id);
        reject(new Error('Het spel antwoordt niet (hangt het, of draait het zonder de bridge?).'));
      }, REQUEST_TIMEOUT_MS);
      this.requests.set(id, { resolve, reject, timer });
      this.send(`stellar:${name}`, [id, ...args]);
    });
  }

  /** Someone starts or stops watching the picture: frames flow while anyone does. */
  watch(delta) {
    const before = this.watchers;
    this.watchers = Math.max(0, this.watchers + delta);
    if (!before && this.watchers) this.send('stellar:stream', [STREAM_FPS]);
    if (before && !this.watchers) this.send('stellar:stream', [0]);
  }

  /** The embedded game's size in pixels (as the editor's Game tab sets it); kept for the next game too. */
  resize(width, height) {
    this.size = { width: Math.round(width), height: Math.round(height) };
    return this.send('embed:window_size', [new Vector2i(this.size.width, this.size.height)]);
  }

  /** The game's sound off or on again (its Master bus); kept for the next game too. False when none is connected. */
  mute(muted) {
    this.muted = Boolean(muted);
    const sent = this.send('stellar:mute', [this.muted]);
    this.emit('change');
    return sent;
  }

  /** The game's volume, 0–1 (the panel's slider), on top of its own Master volume; kept for the next game too. */
  setVolume(volume) {
    if (typeof volume !== 'number' || !Number.isFinite(volume)) throw new Error('Ongeldig volume.');
    this.volume = Math.min(1, Math.max(0, volume));
    const sent = this.send('stellar:volume', [this.volume]);
    this.emit('change');
    return sent;
  }

  pointer(phase, x, y) {
    return this.send('stellar:pointer', [phase, x, y]);
  }

  key(key, pressed, text = '') {
    return this.send('stellar:key', [key, pressed, text]);
  }

  /** The mouse moved by (dx, dy) game pixels while captured (pointer lock): only the movement, as in an FPS. */
  motion(dx, dy) {
    return this.send('stellar:motion', [dx, dy]);
  }

  text(text) {
    return this.send('stellar:text', [text]);
  }

  async screenshot() {
    const [png, width, height] = await this.request('screenshot');
    return { png, width, height };
  }

  async tree() {
    const [json] = await this.request('tree');
    return JSON.parse(json);
  }

  /** Godot's own monitors (bridge _stats): fps, ms per frame, memory, objects, nodes, draw calls. */
  async stats() {
    const [json] = await this.request('stats');
    return JSON.parse(json);
  }

  status() {
    const { width = 0, height = 0 } = this.frame || {};
    return { live: this.live, generation: this.generation, version: this.version, scene: this.scene, width, height,
      captured: this.mouseMode === MOUSE_MODE_CAPTURED, muted: this.muted, volume: this.volume };
  }

  /**
   * Ends the running game: SIGTERM to its process (it ignores the Ctrl-C a terminal sends while its debugger is
   * connected), SIGKILL when it is still there after `timeout` ms. Resolves once it is gone; false when none ran.
   */
  async end({ timeout = END_TIMEOUT_MS, kill = process.kill.bind(process) } = {}) {
    const { pid } = this;
    if (!pid) return false;
    this.pid = 0;
    const alive = () => { try { kill(pid, 0); return true; } catch { return false; } };
    if (!alive()) return false;
    try { kill(pid, 'SIGTERM'); } catch { return false; }
    const until = Date.now() + timeout;
    while (alive() && Date.now() < until) await new Promise((resolve) => { setTimeout(resolve, END_POLL_MS); });
    if (alive()) {
      try { kill(pid, 'SIGKILL'); } catch { /* gone in the meantime */ }
    }
    return true;
  }

  close() {
    this.socket?.destroy();
    this.socket = null;
    this.server?.close();
    this.server = null;
  }
}

const sessions = new Map();

/** Project `root`'s session, made (and listening) on first use. */
export async function sessionFor(root) {
  let session = sessions.get(root);
  if (!session) {
    session = new GameSession(root);
    sessions.set(root, session);
  }
  await session.listen();
  return session;
}

/** The session of `root` if there is one, without making it. */
export const existingSession = (root) => sessions.get(root) || null;

/** Ends every running game (the extension stops) and closes the sessions. */
export async function closeAll() {
  await Promise.all([...sessions.values()].map((session) => session.end().catch(() => false)));
  for (const session of sessions.values()) session.close();
  sessions.clear();
}
