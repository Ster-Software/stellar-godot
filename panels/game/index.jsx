// The Spel panel: a project's game, running embedded (without a window of its own), as a live picture filling the
// panel edge to edge (GameView). Clicks and drags go to the game as the mouse, keys as keys (held while held), and the
// game takes the panel's size, so it is full bleed whatever the panel's shape; Herstarten and Stoppen float over it. Opened with panels.open('game', { instance: root, props: { root } }) by main.mjs; from the + menu it becomes
// the panel of the window's project.
import { useEffect, useRef, useState } from 'react';
import { useExtension, usePanelEvent, usePanelState, useStellar, useSubtitle, useT } from 'stellar';
import { Button, Empty, Icon } from 'stellar/ui';
import { godotKey, typedText } from '../../shared/keys.js';
import { gameSize } from '../../shared/size.js';
import { GameView, useSize } from './GameView.jsx';
import { VolumeControl } from './VolumeControl.jsx';

const POLL_MS = 1000;
const RESIZE_DELAY_MS = 250;
const TOAST_REPEAT_MS = 3000;
const RECONNECT_MS = 1000;
// How often the panel asks the running game what it takes, and how many answers the chart shows (a minute).
const STATS_POLL_MS = 2000;
const STATS_HISTORY = 30;

/**
 * What the live game takes (main.mjs stats), asked every STATS_POLL_MS while `live`: the answers so far, the last
 * STATS_HISTORY of them, oldest first; empty until something is known.
 */
function useStats(extension, root, live) {
  const [stats, setStats] = useState([]);
  useEffect(() => {
    if (!live) { setStats([]); return undefined; }
    let alive = true;
    const keep = (s) => setStats((before) => [...before, s].slice(-STATS_HISTORY));
    const ask = () => extension.call('stats', { root }).then((s) => alive && s && keep(s), () => {});
    ask();
    const timer = setInterval(ask, STATS_POLL_MS);
    return () => { alive = false; clearInterval(timer); };
  }, [extension, root, live]);
  return stats;
}

/** Bytes as MB (or GB). */
const megabytes = (bytes) => {
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
};

// What the stats block shows, top to bottom: the value of an answer (null when unknown) and how it reads.
const STATS_ROWS = [
  { id: 'fps', value: (s) => s.godot?.fps, text: (v) => `${Math.round(v)} FPS` },
  { id: 'cpu', value: (s) => s.process?.cpu, text: (v) => `${Math.round(v)}% CPU` },
  { id: 'memory', value: (s) => s.process?.memory, text: megabytes },
];

/**
 * Lowest–highest of `values` between brackets, without the unit the value beside it already shows ("[79–93]" next to
 * "89 FPS"); with units only when the two differ ("[980 MB–1.1 GB]").
 */
const range = (values, text) => {
  const [low, high] = [text(Math.min(...values)), text(Math.max(...values))];
  const unit = (s) => s.replace(/^[\d.]+/, '');
  const number = (s) => s.match(/^[\d.]+/)?.[0] ?? s;
  return unit(low) === unit(high) ? `[${number(low)}–${number(high)}]` : `[${low}–${high}]`;
};

/** `values` (oldest first) as bars filling the block's width, scaled to the largest; room left empty on the left. */
function StatsChart({ values }) {
  const max = Math.max(0, ...values);
  return (
    <span aria-hidden className="flex h-6 w-full items-end gap-px">
      {Array.from({ length: STATS_HISTORY - values.length }, (_, i) => <span key={`empty${i}`} className="flex-1" />)}
      {values.map((v, i) => (
        <span key={i} className="min-h-px flex-1 bg-primary" style={{ height: `${max > 0 ? (v / max) * 100 : 0}%` }} />
      ))}
    </span>
  );
}

/**
 * The game's numbers as in stats.js, see-through at the top right: frames per second, then the process's CPU (in
 * percent of one core) and memory as the OS sees them, each with its lowest and highest beside it and the last
 * STATS_HISTORY answers as a chart below. What the game doesn't give is left out; nothing at all until something is
 * known. The gauge in the toolbar shows or hides it.
 */
function StatsReadout({ history }) {
  const t = useT();
  const last = history[history.length - 1];
  if (!last) return null;
  const rows = STATS_ROWS.filter((row) => row.value(last) != null);
  if (!rows.length) return null;
  return (
    <div className="pointer-events-none absolute top-0 right-0 z-10 p-3">
      <div data-game-stats=""
        className="pointer-events-auto flex w-36 flex-col gap-2 rounded-lg border bg-popover/50 p-1.5 text-xs tabular-nums">
        {rows.map((row) => {
          const values = history.map(row.value).filter((v) => v != null).map(Number);
          return (
            <div key={row.id} className="flex flex-col gap-1" title={row.id === 'cpu' ? t('stats.cpuHint') : undefined}>
              <span className="flex items-baseline justify-between gap-2 whitespace-nowrap">
                <span className="text-foreground">{row.text(values[values.length - 1])}</span>
                <span className="text-muted-foreground">{range(values, row.text)}</span>
              </span>
              <StatsChart values={values} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The extension's state of the game of `root`, polled and loaded again when main.mjs says something changed. */
function useGameState(extension, root) {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let alive = true;
    let timer = null;
    const load = () => extension.call('state', { root }).then(
      (next) => { if (alive) { setState(next); setError(null); } },
      (e) => { if (alive) setError(e.message); },
    );
    const poll = async () => {
      await load();
      if (alive) timer = setTimeout(poll, POLL_MS);
    };
    poll();
    const off = extension.on('changed', load);
    return () => { alive = false; clearTimeout(timer); off?.(); };
  }, [extension, root]);
  return { state, error };
}

/** Keys held down on the picture: pressed once, released on key up or when the picture loses focus. */
function useKeys(send) {
  const held = useRef(new Set());
  const onKey = (event) => {
    if (event.metaKey) return false; // ⌘-combinations stay Stellar's
    const key = godotKey(event);
    if (!key) return false;
    if (!event.repeat) {
      held.current.add(key);
      send(key, true, typedText(event));
    }
    return true;
  };
  const onKeyUp = (event) => {
    const key = godotKey(event);
    if (!key || !held.current.has(key)) return;
    held.current.delete(key);
    send(key, false, '');
  };
  const releaseAll = () => {
    for (const key of held.current) send(key, false, '');
    held.current.clear();
  };
  return { onKey, onKeyUp, releaseAll };
}

/**
 * What goes wrong in the panel, as a toast in its window (main.mjs, notify.error), as the sidebar does; the same
 * message again within a moment (a drag over a game that just ended) only once.
 */
function useFailToast(extension) {
  const last = useRef({ text: '', at: 0 });
  return (error, title) => {
    const message = error?.message || String(error);
    const now = Date.now();
    if (message === last.current.text && now - last.current.at < TOAST_REPEAT_MS) return;
    last.current = { text: message, at: now };
    extension.call('failed', { title, message }).catch(() => {});
  };
}

function NoProject() {
  const t = useT();
  const extension = useExtension();
  const stellar = useStellar();
  const fail = useFailToast(extension);
  const start = async () => {
    try {
      const root = await extension.call('here', {});
      await stellar.setInstance?.({ instance: root, props: { root }, title: stellar.project?.name || 'Godot' });
      await extension.call('start', { root });
    } catch (e) {
      fail(e, t('startFailed'));
    }
  };
  return (
    <Empty>
      <div className="flex max-w-72 flex-col items-center gap-3 text-center">
        <p className="text-sm text-muted-foreground">{t('panel.noGame')}</p>
        <Button variant="default" icon="Play" onClick={start}>{t('start')}</Button>
      </div>
    </Empty>
  );
}

export default function Game({ root = null }) {
  if (!root) return <NoProject />;
  return <GameScreen root={root} />;
}

function GameScreen({ root }) {
  const t = useT();
  const extension = useExtension();
  const { state, error: stateError } = useGameState(extension, root);
  const stats = useStats(extension, root, Boolean(state?.live));
  // The numbers' bar, on or off with the gauge in the toolbar (kept per panel).
  const [statsHidden, setStatsHidden] = usePanelState('statsHidden', false);
  const [connection, setConnection] = useState(0);
  const [fitted, setFitted] = usePanelState('fitted', false);
  const box = useRef(null);
  const boxSize = useSize(box);
  const toast = useFailToast(extension);
  const fail = (e) => toast(e, t('panel.title'));
  const call = (method, args = {}) => extension.call(method, { root, ...args });
  const keys = useKeys((key, pressed, text) => { call('key', { key, pressed, text }).catch(fail); });
  // A hidden panel can lose its picture: connect again when it is shown.
  usePanelEvent('show', () => setConnection((n) => n + 1));
  // One viewer per game: the server ends the previous connection when a new one comes (lib/stream.mjs). The address
  // stays the same while games come and go; only a lost picture connects again, after a moment.
  const reconnect = () => { setTimeout(() => setConnection((n) => n + 1), RECONNECT_MS); };
  // Frame kopiëren: the frame on screen as a PNG on the clipboard (to paste in a chat, Sketchpad, a document).
  const copyFrame = async () => {
    try {
      const blob = await (await fetch(await call('frame'))).blob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      await extension.call('copied', { text: t('panel.frameCopied') });
    } catch (e) { toast(e, t('panel.copyFailed')); }
  };
  useSubtitle(state?.live ? state.scene?.replace(/^res:\/\//, '') : undefined);

  const live = Boolean(state?.live);
  // Geluid uit/aan and the volume: what the game's session says (it keeps it for the next game, Herstarten included).
  const muted = Boolean(state?.muted);
  const volume = typeof state?.volume === 'number' ? state.volume : 1;
  const embedded = state?.mode !== 'window';
  // The game takes the panel's size (in device pixels, after the panel has stopped changing), or fitted the project's.
  // A switch between fitted and full bleed goes to the game at once; a panel being resized only once it stops.
  const target = gameSize(boxSize, window.devicePixelRatio || 1, fitted ? state?.window : null);
  const shownFitted = useRef(fitted);
  useEffect(() => {
    if (!live || !embedded || !target) return undefined;
    const switched = shownFitted.current !== fitted;
    shownFitted.current = fitted;
    const timer = setTimeout(() => { call('resize', target).catch(() => {}); }, switched ? 0 : RESIZE_DELAY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, embedded, fitted, target?.width, target?.height, state?.generation]);

  // The box is always there, so its size is known from the start (the game's size follows it).
  const frame = (children) => (
    <div ref={box} data-panel-edge className="relative h-full min-h-0 flex-1 overflow-hidden" onKeyUp={keys.onKeyUp} onBlur={keys.releaseAll}>
      {children}
    </div>
  );
  if (stateError && !state) return frame(<Empty>{stateError}</Empty>);
  if (!state) return frame(null);

  // The size the panel gives the embedded game, at once (not after the next poll), so a switch shows straight away;
  // else what the game said, or the project's own size before it said anything.
  const screen = (embedded && target)
    || (state.width && state.height ? { width: state.width, height: state.height } : null)
    || { width: state.window?.width || 1152, height: state.window?.height || 648 };
  const act = (method) => call(method).catch((e) => toast(e, t(method === 'stop' ? 'stopFailed' : 'startFailed')));
  const overlay = (
    <>
      {!live && (
        <div className="pointer-events-auto absolute inset-0 flex flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
          {state.running
            ? <span className="animate-pulse">{t('panel.connecting')}</span>
            : <Button variant="default" icon="Play" onClick={() => act('start')}>{t('start')}</Button>}
        </div>
      )}
      {live && !embedded && (
        <div className="absolute inset-x-0 top-0 border-b bg-background/80 px-3 py-1.5 text-center text-xs text-muted-foreground backdrop-blur">{t('panel.inWindow')}</div>
      )}
    </>
  );

  return frame(
    <>
      <GameView
        src={live ? `${state.url}&c=${connection}` : null}
        screen={screen}
        fitted={fitted}
        onPointer={live ? (phase, p) => call('pointer', { phase, x: p.x, y: p.y }) : undefined}
        captured={live && Boolean(state.captured)}
        onMotion={(dx, dy) => call('motion', { dx, dy })}
        onKey={live ? keys.onKey : undefined}
        onError={fail}
        onPictureLost={reconnect}
        overlay={overlay}
        menu={live ? [{ label: t('panel.copyFrame'), icon: 'Copy', onClick: copyFrame }] : null}
      />
      {/* Always there, centred at the bottom: a bar like Stellar's own floating toolbars (border, rounded, popover
          background, shadow). Start or Herstarten, Stoppen, fitted or full bleed, sound off or on, and the numbers' bar on or off. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center p-3">
        <div role="toolbar" aria-label={t('panel.title')} className="pointer-events-auto flex items-center gap-0.5 rounded-xl border bg-popover p-1 shadow-xl">
          {state.running
            ? <Button variant="ghost" size="icon-sm" title={t('restart')} aria-label={t('restart')} onClick={() => act('restart')}><Icon name="RotateCw" size={14} /></Button>
            : <Button variant="ghost" size="icon-sm" title={t('start')} aria-label={t('start')} onClick={() => act('start')}><Icon name="Play" size={14} /></Button>}
          <Button variant="ghost" size="icon-sm" title={t('stop')} aria-label={t('stop')} disabled={!state.running} onClick={() => act('stop')}><Icon name="Stop" size={14} /></Button>
          <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
          <Button variant="ghost" size="icon-sm" title={t(fitted ? 'panel.fill' : 'panel.fit')} aria-label={t(fitted ? 'panel.fill' : 'panel.fit')}
            aria-pressed={fitted} disabled={!embedded} className={fitted ? 'bg-accent' : undefined} onClick={() => setFitted(!fitted)}>
            <Icon name={fitted ? 'Maximize' : 'FitScreen'} size={14} />
          </Button>
          <VolumeControl muted={muted} volume={volume} onMute={(next) => { call('mute', { muted: next }).catch(fail); }}
            onVolume={(next) => { call('volume', { volume: next }).catch(fail); }} />
          <Button variant="ghost" size="icon-sm" title={t(statsHidden ? 'panel.showStats' : 'panel.hideStats')} aria-label={t(statsHidden ? 'panel.showStats' : 'panel.hideStats')}
            aria-pressed={!statsHidden} className={statsHidden ? undefined : 'bg-accent'} onClick={() => setStatsHidden(!statsHidden)}>
            <Icon name="Gauge" size={14} />
          </Button>
        </div>
      </div>
      {!statsHidden && <StatsReadout history={stats} />}
    </>,
  );
}
