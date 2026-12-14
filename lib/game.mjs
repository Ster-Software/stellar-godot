// Running a project's game, for the sidebar, the commands, the Spel panel and the agents' tools alike: in the
// project's one game terminal (lib/runs.mjs, so its output is there), always with the bridge (bridge/
// stellar_bridge.gd) and the project's session (lib/session.mjs). In the panel (the default) the game runs embedded,
// without a window of its own, and the panel shows its picture; in a window it runs as the user knows it.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { i18n, panels, settings, terminal } from 'stellar/extension';
import { findGodot, isGodotProject } from './godot.mjs';
import { parseGodotConfig, projectFacts } from './project.mjs';
import { createRuns } from './runs.mjs';
import { closeAll, existingSession, sessionFor } from './session.mjs';
import { startStreamServer } from './stream.mjs';
import { processUsage } from './usage.mjs';
import { bridgeCommand, sceneParts } from '../shared/scenes.js';

/** project.godot's facts alone (the name, the window), quick enough for the panel's polling. */
async function facts(root) {
  const text = await fs.readFile(path.join(root, 'project.godot'), 'utf8').catch(() => '');
  const found = projectFacts(parseGodotConfig(text));
  return { ...found, name: found.name || path.basename(root) };
}

export const BRIDGE_DIR = fileURLToPath(new URL('../bridge/', import.meta.url));
const BRIDGE = path.join(BRIDGE_DIR, 'stellar_bridge.gd');
export const PANEL = 'game';
const MODES = ['panel', 'window'];
const CONNECT_TIMEOUT_MS = 45_000;
const POLL_MS = 100;

let runs = null;
let streams = null;
let changed = () => {};
const modes = new Map(); // project root → where its game runs now
const watched = new Set(); // game terminals whose end is followed
// Projects whose game runs (started, not yet stopped or ended), with the session's generation from before that start:
// a game that connects after it is this one, and its end (the debugger's connection closing) means it stopped.
const playing = new Map(); // project root → generation
const followed = new WeakSet(); // sessions whose changes (connected, mouse captured) reach the panel

/** Sets up the game terminals and the picture's server; `onChange` when a game starts or ends. */
export async function initGame({ onChange = () => {} } = {}) {
  runs = createRuns(terminal);
  streams = await startStreamServer();
  changed = onChange;
}

/**
 * The extension stops (Stellar quits, or restarts it after a change): its games stop too, or they would run on
 * without a way back to them (the debugger's port goes with the extension). Stellar after 2.0.9 does this itself for
 * every terminal an extension started (also after a crash); this keeps it for 2.0.9 and older, where a second Ctrl-C
 * does no harm.
 */
export async function disposeGame() {
  await closeAll();
  await Promise.all((runs?.roots() || []).map((root) => runs.stop(root).catch(() => false)));
  await streams?.close();
}

/** The Godot program; an error when it isn't on this computer. */
export function godotOrFail() {
  const godot = findGodot();
  if (!godot) throw new Error(i18n.t('godotMissing'));
  return godot;
}

/** Where a game runs: as asked, else the setting godot.runIn (the panel by default). */
async function modeOf(asked) {
  if (MODES.includes(asked)) return asked;
  return (await settings.get('godot.runIn')) === 'window' ? 'window' : 'panel';
}

/**
 * Starts the game (`scene` empty: from its main scene) or one scene of project `root`, in the panel or a window;
 * opens the panel for it. → { mode, name, generation }: the session's generation before, to wait for this game.
 */
export async function startGame(root, { scene = '', mode: asked } = {}) {
  if (!(await isGodotProject(root))) throw new Error(i18n.t('noProject'));
  const godot = godotOrFail();
  const mode = await modeOf(asked);
  const session = await sessionFor(root);
  if (!followed.has(session)) {
    followed.add(session);
    session.on('change', () => changed());
    session.on('ended', (generation) => {
      if (playing.has(root) && generation > playing.get(root)) gone(root);
    });
  }
  const name = scene ? sceneParts(scene).name : (await facts(root)).name;
  const generation = session.generation;
  const command = bridgeCommand(godot, { bridge: BRIDGE, port: session.port, scene, embedded: mode === 'panel' });
  await session.end();
  const id = await runs.start(root, command, i18n.t('game', { name }));
  modes.set(root, mode);
  playing.set(root, session.generation);
  giveUpIfSilent(root, session);
  if (!watched.has(id)) {
    watched.add(id);
    const ended = terminal.onExit(id, () => {
      ended.dispose();
      watched.delete(id);
      runs.forget(id);
      gone(root);
    });
  }
  if (mode === 'panel') await panels.open(PANEL, { instance: root, props: { root }, title: name });
  changed();
  return { mode, name, generation };
}

/** Waits until a game newer than `generation` has said hello to project `root`'s session; its session. */
export async function waitForGame(root, generation, timeout = CONNECT_TIMEOUT_MS) {
  const session = await sessionFor(root);
  const until = Date.now() + timeout;
  while (!(session.live && session.generation > generation && session.version)) {
    if (Date.now() > until) throw new Error(i18n.t('notConnected'));
    await new Promise((resolve) => { setTimeout(resolve, POLL_MS); });
  }
  return session;
}

/** The game of `root` no longer runs (stopped, quit, crashed, its terminal closed). */
function gone(root) {
  playing.delete(root);
  changed();
}

/** A game that never connects (it failed to start: see its terminal) doesn't stay "connecting" for ever. */
function giveUpIfSilent(root, session) {
  const generation = playing.get(root);
  setTimeout(() => {
    if (playing.get(root) === generation && session.generation <= generation) gone(root);
  }, CONNECT_TIMEOUT_MS).unref?.();
}

/** The game of `root` ended first: with its debugger connected Godot ignores the terminal's Ctrl-C. */
const endGame = (root) => existingSession(root)?.end() ?? Promise.resolve(false);

export async function restartGame(root) {
  await endGame(root);
  const done = await runs.restart(root);
  const session = existingSession(root);
  if (done && session) {
    playing.set(root, session.generation);
    giveUpIfSilent(root, session);
  }
  changed();
  return done;
}

export async function stopGame(root) {
  playing.delete(root);
  const ended = await endGame(root);
  const done = (await runs.stop(root)) || ended;
  changed();
  return done;
}

/** Whether the game of `root` runs (or is starting): not merely that its terminal is still there. */
export const isRunning = (root) => playing.has(root);
export const modeNow = (root) => modes.get(root) || null;
export const gameTerminal = (root) => runs?.terminalOf(root) ?? null;

/** Project `root`'s running game: its session, or an error that says to start it. */
export function liveSession(root) {
  const session = existingSession(root);
  if (!session?.live) throw new Error(i18n.t('notRunning'));
  return session;
}

// A game started with an older bridge never answers "stats": not waited for as long as a real request.
const STATS_TIMEOUT_MS = 1500;

/**
 * What project `root`'s running game takes: `{ godot, process }`, Godot's own monitors (null when its bridge doesn't
 * know "stats") and the process's CPU and memory as the OS sees them (null on Windows). Null when no game runs.
 */
export async function gameStats(root) {
  const session = existingSession(root);
  if (!session?.live) return null;
  const late = new Promise((resolve) => { setTimeout(() => resolve(null), STATS_TIMEOUT_MS); });
  const [godot, usage] = await Promise.all([
    Promise.race([session.stats().catch(() => null), late]),
    processUsage(session.pid),
  ]);
  return { godot, process: usage };
}

/** What the panel shows: the picture's address, the game's state and the project's own window size. */
export async function panelState(root) {
  const session = await sessionFor(root);
  const info = await facts(root);
  return {
    url: streams.url(root),
    running: isRunning(root),
    mode: modeNow(root),
    name: info.name,
    window: info.window,
    ...session.status(),
  };
}
