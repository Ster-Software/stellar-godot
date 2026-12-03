// The Godot extension's tools for agents (Stellar offers them as godot_…), as the Xcode and Android extensions':
// the project's facts, a headless check of every script and scene, and its game, started with Stellar's bridge in it
// (lib/game.mjs; by default embedded in the Spel panel, without a window): its picture, its scene tree with where
// everything is on screen, taps, swipes, keys and typing, and what it printed. Coordinates are in the pixels of
// godot_screenshot, the same as the rects of godot_tree.
import { i18n, terminal, tools, z } from 'stellar/extension';
import { projectInfo } from './lib/godot.mjs';
import { checkProject } from './lib/check.mjs';
import { treeLines } from './lib/tree.mjs';
import { BRIDGE_DIR, gameTerminal, godotOrFail, isRunning, liveSession, modeNow, startGame, stopGame, waitForGame } from './lib/game.mjs';

const LOG_CHARS = 12_000;
const SWIPE_STEPS = 12;
const MAX_HOLD_MS = 10_000;

function rootOf(context) {
  const root = context?.project?.root;
  if (!root) throw new Error(i18n.t('openProject'));
  return root;
}

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

tools.register('project', {
  title: 'Godot-project',
  description: 'Het Godot-project van deze chat: naam, hoofdscène, Godot-versie (van het project en geïnstalleerd), renderer, '
    + 'venstergrootte, autoloads, aantal input-acties, scènes, exportpresets, plug-ins, en of het spel nu draait (en waar).',
  readOnly: true,
  run: async (_args, context) => {
    const root = rootOf(context);
    const { icon, ...info } = await projectInfo(root);
    if (!info.exists) return i18n.t('noProject');
    return { ...info, running: isRunning(root), runningIn: modeNow(root) };
  },
});

tools.register('check', {
  title: 'Godot-check',
  description: 'Laadt elk script (.gd), elke scène (.tscn) en resource (.tres) van het project zonder venster en geeft wat Godot '
    + 'fout vindt, met bestand en regel: parse- en typefouten, ontbrekende resources. Snel, zonder het spel te starten; '
    + 'gebruik het na elke wijziging aan scripts of scènes.',
  readOnly: true,
  run: async (_args, context) => {
    const result = await checkProject(godotOrFail(), rootOf(context), BRIDGE_DIR);
    return result.errors.length ? result : `Alles laadt: ${result.checked} bestanden gecontroleerd, geen fouten.`;
  },
});

tools.register('run', {
  title: 'Godot-spel starten',
  description: 'Start het spel (vanaf de hoofdscène) of één scène in de spelterminal van het project, met Stellars bridge erin, '
    + 'en wacht tot het draait. Standaard in het Spel-paneel van Stellar (zonder eigen venster, de gebruiker ziet het daar); '
    + 'where: "window" in een gewoon Godot-venster. Een spel dat al draait wordt vervangen. Daarna werken godot_screenshot, '
    + 'godot_tree, godot_tap, godot_swipe, godot_key, godot_type en godot_logs.',
  input: {
    scene: z.string().regex(/^res:\/\/.+\.tscn$/).optional().describe('Eén scène, als res://pad/naar/scene.tscn; zonder: de hoofdscène'),
    where: z.enum(['panel', 'window']).optional().describe('panel (standaard, de instelling godot.runIn) of window'),
  },
  run: async ({ scene, where }, context) => {
    const root = rootOf(context);
    const { mode, generation } = await startGame(root, { scene: scene || '', mode: where });
    const session = await waitForGame(root, generation);
    await wait(500);
    return `Het spel draait (Godot ${session.version}, ${mode === 'panel' ? 'in het Spel-paneel' : 'in een venster'}), scène ${session.scene || 'onbekend'}.`;
  },
});

tools.register('stop', {
  title: 'Godot-spel stoppen',
  description: 'Stopt het spel dat in de spelterminal van het project draait.',
  run: async (_args, context) => ((await stopGame(rootOf(context))) ? 'Het spel is gestopt.' : 'Er draaide geen spel.'),
});

tools.register('screenshot', {
  title: 'Godot-screenshot',
  description: 'Een screenshot van het draaiende spel, zoals het nu in beeld is. Coördinaten voor godot_tap en godot_swipe zijn '
    + 'in pixels van dit beeld.',
  readOnly: true,
  run: async (_args, context) => {
    const shot = await liveSession(rootOf(context)).screenshot();
    return {
      content: [
        { type: 'image', data: shot.png.toString('base64'), mimeType: 'image/png' },
        { type: 'text', text: `${shot.width}×${shot.height} pixels.` },
      ],
    };
  },
});

tools.register('tree', {
  title: 'Godot-scèneboom',
  description: 'De scèneboom van het draaiende spel: elke node met type, script, tekst, en waar hij in beeld staat ([x,y b×h] van '
    + 'een Control, "at x,y" van een Node2D, in pixels van godot_screenshot; tik op het midden van een rect). Verborgen nodes '
    + 'en Controls buiten beeld staan erin zonder hun kinderen. Sneller en preciezer dan een screenshot om iets te vinden.',
  readOnly: true,
  run: async (_args, context) => {
    const tree = await liveSession(rootOf(context)).tree();
    const lines = treeLines(tree.root);
    return `Scène ${tree.current_scene || '(geen)'}, beeld ${tree.size[0]}×${tree.size[1]}.\n${lines.join('\n')}`;
  },
});

const point = { x: z.number().min(0), y: z.number().min(0) };

tools.register('tap', {
  title: 'Tikken in het spel',
  description: 'Tikt (klikt met de linkermuisknop) op (x, y), in pixels van godot_screenshot. Het spel krijgt het als muis, en als '
    + 'aanraking wanneer het project aanraking uit de muis nabootst.',
  input: { ...point, hold_ms: z.number().int().min(0).max(MAX_HOLD_MS).optional().describe('Hoe lang ingedrukt, standaard 60 ms') },
  run: async ({ x, y, hold_ms: hold = 60 }, context) => {
    const session = liveSession(rootOf(context));
    session.pointer('down', x, y);
    await wait(hold);
    session.pointer('up', x, y);
    return `Getikt op (${x}, ${y}).`;
  },
});

tools.register('swipe', {
  title: 'Vegen in het spel',
  description: 'Sleept van (x1, y1) naar (x2, y2), in pixels van godot_screenshot (de muis ingedrukt, in stappen).',
  input: { x1: z.number(), y1: z.number(), x2: z.number(), y2: z.number(), duration: z.number().int().min(50).max(MAX_HOLD_MS).optional().describe('Milliseconden, standaard 300') },
  run: async ({ x1, y1, x2, y2, duration = 300 }, context) => {
    const session = liveSession(rootOf(context));
    session.pointer('down', x1, y1);
    for (let i = 1; i <= SWIPE_STEPS; i += 1) {
      await wait(duration / SWIPE_STEPS);
      const t = i / SWIPE_STEPS;
      session.pointer(i === SWIPE_STEPS ? 'up' : 'move', x1 + (x2 - x1) * t, y1 + (y2 - y1) * t);
    }
    return 'Geveegd.';
  },
});

tools.register('key', {
  title: 'Toets in het spel',
  description: 'Drukt een toets in en laat hem los, met Godots naam ervan: "A", "Space", "Enter", "Escape", "Left", "Up", "Shift", '
    + '"F1", "Kp 1". Met hold_ms houdt hij hem zo lang ingedrukt (lopen met WASD of de pijltjes).',
  input: { key: z.string().min(1).max(32), hold_ms: z.number().int().min(0).max(MAX_HOLD_MS).optional().describe('Standaard 60 ms') },
  run: async ({ key, hold_ms: hold = 60 }, context) => {
    const session = liveSession(rootOf(context));
    session.key(key, true, key.length === 1 ? key.toLowerCase() : '');
    await wait(hold);
    session.key(key, false);
    return `Toets ${key} (${hold} ms).`;
  },
});

tools.register('type', {
  title: 'Typen in het spel',
  description: 'Typt tekst in het veld dat focus heeft (tik er eerst op), teken voor teken; een regeleinde is Enter.',
  input: { text: z.string().min(1).max(1000) },
  run: async ({ text }, context) => {
    liveSession(rootOf(context)).text(text);
    return 'Getypt.';
  },
});

tools.register('logs', {
  title: 'Godot-uitvoer',
  description: 'Wat het spel in de spelterminal schreef (print, waarschuwingen, fouten met script en regel), de laatste regels, '
    + 'en de fouten die de debugger van het draaiende spel kreeg.',
  readOnly: true,
  run: async (_args, context) => {
    const root = rootOf(context);
    const id = gameTerminal(root);
    const read = id ? await terminal.read(id) : null;
    let session = null;
    try { session = liveSession(root); } catch { session = null; }
    return {
      running: isRunning(root),
      output: read ? read.text.slice(-LOG_CHARS) : 'Er is (nog) geen spelterminal: start het spel met godot_run.',
      errors: session?.errors || [],
    };
  },
});
