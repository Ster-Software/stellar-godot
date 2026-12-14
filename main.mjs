// The Godot extension (was Stellar's own Godot tab): a project with a project.godot gets an icon with a sidebar to
// start the game or one scene, start it again or stop it (in one terminal, like the Run bar of VS Code's Godot
// extension), export a preset headless, and open the project in the Godot editor. The game runs with Stellar's bridge
// in it (lib/game.mjs): by default embedded, without a window, in the Spel panel (panels/game), which shows its
// picture and passes on clicks and keys; agents use the same game through mcp.mjs. The icon shows only in windows
// whose project is a Godot project.
import { activityBar, commands, i18n, notify, panels, projects, sidebar, terminal, windows } from 'stellar/extension';
import { isGodotProject, openEditor, projectInfo } from './lib/godot.mjs';
import { PANEL, disposeGame, gameStats, godotOrFail, initGame, isRunning, liveSession, modeNow, panelState, restartGame, startGame, stopGame } from './lib/game.mjs';
import { sessionFor } from './lib/session.mjs';
import { exportCommand } from './shared/scenes.js';

const INSTALL = 'brew install --cask godot';
const POINTER_PHASES = ['down', 'move', 'up'];
const MAX_KEY = 32;
const MAX_SIZE = 4096;

/** The project of the window the sidebar or command is used in; an error without one. */
function rootOf(context) {
  const root = context?.project?.root;
  if (!root) throw new Error(i18n.t('openProject'));
  return root;
}

/** The project a Spel panel is for (its props); an error when it isn't a Godot project. */
async function panelRoot(root) {
  if (typeof root !== 'string' || !root || !(await isGodotProject(root))) throw new Error(i18n.t('noProject'));
  return root;
}

const finite = (n) => typeof n === 'number' && Number.isFinite(n);

/** Shows the icon in window `window` only when project `root` is a Godot project. */
async function followProject(window, root) {
  const visible = Boolean(root) && await isGodotProject(root).catch(() => false);
  await activityBar.update({ visible }, { window }).catch(() => {});
}

/** The Spel panel's calls: its state, Start/Herstarten/Stoppen, and the clicks, keys and size it passes on. */
const panelHandlers = {
  // What went wrong in the panel, as a toast in its window (errors are toasts, as in the sidebar).
  failed: ({ title, message }) => notify.error({ title: String(title || ''), body: String(message || '').slice(-400) }),
  // Opened from the + menu, without a project of its own: the window's project.
  here: async (args, ctx) => panelRoot(rootOf(ctx)),
  state: async ({ root }) => panelState(await panelRoot(root)),
  // What the game takes, for the numbers in the panel's toolbar (the sidebar's Prestaties has them all).
  stats: async ({ root }) => gameStats(await panelRoot(root)),
  start: async ({ root }) => { await startGame(await panelRoot(root), { mode: 'panel' }); return true; },
  restart: async ({ root }) => restartGame(await panelRoot(root)),
  stop: async ({ root }) => stopGame(await panelRoot(root)),
  pointer: async ({ root, phase, x, y }) => {
    if (!POINTER_PHASES.includes(phase) || !finite(x) || !finite(y)) throw new Error('Ongeldige aanraking.');
    return liveSession(await panelRoot(root)).pointer(phase, x, y);
  },
  // While the pointer is locked (the game captured the mouse): only how far it moved, in game pixels.
  motion: async ({ root, dx, dy }) => {
    if (!finite(dx) || !finite(dy)) throw new Error('Ongeldige beweging.');
    return liveSession(await panelRoot(root)).motion(dx, dy);
  },
  // The frame on screen now, as a PNG data: URL (the panel puts it on the clipboard: Frame kopiëren).
  frame: async ({ root }) => {
    const shot = await liveSession(await panelRoot(root)).screenshot();
    return `data:image/png;base64,${shot.png.toString('base64')}`;
  },
  // The mute button in the panel's toolbar: the game's sound off or on (kept for the next game too).
  mute: async ({ root, muted }) => (await sessionFor(await panelRoot(root))).mute(Boolean(muted)),
  // The volume slider that opens over the mute button: 0–1 (kept for the next game too).
  volume: async ({ root, volume }) => (await sessionFor(await panelRoot(root))).setVolume(Number(volume)),
  copied: ({ text }) => notify.success(String(text || '')),
  key: async ({ root, key, pressed, text = '' }) => {
    if (typeof key !== 'string' || !key || key.length > MAX_KEY) throw new Error('Ongeldige toets.');
    return liveSession(await panelRoot(root)).key(key, Boolean(pressed), String(text).slice(0, 1));
  },
  // The panel's box, in pixels: the embedded game takes that size (as the editor's Game tab).
  resize: async ({ root, width, height }) => {
    if (!finite(width) || !finite(height) || width < 16 || height < 16 || width > MAX_SIZE || height > MAX_SIZE) return false;
    const session = liveSession(await panelRoot(root));
    return modeNow(root) === 'panel' ? session.resize(width, height) : false;
  },
};

export async function activate(context) {
  const changed = () => {
    sidebar.emit('changed', {});
    panels.emit(PANEL, 'changed', {});
  };
  await initGame({ onChange: changed });

  // Hidden until a window's project turns out to be a Godot project.
  await activityBar.update({ visible: false }, { window: 'all' });
  for (const w of await windows.get()) followProject(w.id, w.project);

  const start = async (root, scene = '') => { await startGame(root, { scene }); return true; };

  context.subscriptions.push(
    projects.onOpen(({ window, project }) => followProject(window, project?.root)),
    commands.register('godot.start', (args, ctx) => start(rootOf(ctx))),
    commands.register('godot.startInWindow', async (args, ctx) => { await startGame(rootOf(ctx), { mode: 'window' }); return true; }),
    commands.register('godot.openEditor', (args, ctx) => openEditor(rootOf(ctx), i18n.t('godotMissing'))),
    // A .tscn right-clicked in the file tree (menus.explorer): that scene, as res:// of the project it is in.
    commands.register('godot.runScene', ({ paths = [] } = {}, ctx) => {
      const root = rootOf(ctx);
      const file = paths[0];
      if (!file || !file.startsWith(`${root}/`)) throw new Error(i18n.t('noProject'));
      return start(root, `res://${file.slice(root.length + 1)}`);
    }),
    panels.handle(PANEL, panelHandlers),
    // Closing the Spel panel ends the game it showed: embedded, it has no window to go on in.
    ...(panels.onClose ? [panels.onClose(PANEL, ({ props }) => {
      const root = props?.root;
      if (root && modeNow(root) === 'panel' && isRunning(root)) return stopGame(root);
      return undefined;
    })] : []),
    sidebar.handle({
      info: async (args, ctx) => ({ ...(await projectInfo(rootOf(ctx))), running: isRunning(rootOf(ctx)) }),
      start: ({ scene = '' } = {}, ctx) => start(rootOf(ctx), scene),
      restart: (args, ctx) => restartGame(rootOf(ctx)),
      stop: (args, ctx) => stopGame(rootOf(ctx)),
      // What the running game takes (Prestaties): Godot's monitors and the process's CPU and memory; null without one.
      stats: (args, ctx) => gameStats(rootOf(ctx)),
      // An export preset built without the editor, in a terminal of its own.
      export: async ({ preset }, ctx) => {
        const root = rootOf(ctx);
        const command = exportCommand(godotOrFail(), preset);
        if (!command) throw new Error(i18n.t('noExportPath'));
        await terminal.run(command, { title: i18n.t('exportTitle', { name: preset.name }), cwd: root });
        return true;
      },
      openEditor: (args, ctx) => openEditor(rootOf(ctx), i18n.t('godotMissing')),
      // Godot isn't there: Homebrew installs it in a terminal; the sidebar looks again until it is.
      install: async (args, ctx) => {
        await terminal.run(INSTALL, { title: i18n.t('installing'), cwd: rootOf(ctx) });
        return true;
      },
      // What went wrong in the sidebar, as a toast in its window (THEME.md: errors are toasts).
      failed: ({ title, message }) => notify.error({ title, body: String(message || '').slice(-400) }),
    }),
  );
}

export async function deactivate() {
  await disposeGame();
}
