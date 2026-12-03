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

const POLL_MS = 1000;
const RESIZE_DELAY_MS = 250;
const TOAST_REPEAT_MS = 3000;
const RECONNECT_MS = 1000;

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
          background, shadow). Start or Herstarten, Stoppen, and fitted or full bleed. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center p-3">
        <div role="toolbar" aria-label={t('panel.title')} className="pointer-events-auto flex items-center gap-0.5 rounded-[9px] border bg-popover p-0.5 shadow-xl">
          {state.running
            ? <Button variant="ghost" size="icon-sm" title={t('restart')} aria-label={t('restart')} onClick={() => act('restart')}><Icon name="RotateCw" size={14} /></Button>
            : <Button variant="ghost" size="icon-sm" title={t('start')} aria-label={t('start')} onClick={() => act('start')}><Icon name="Play" size={14} /></Button>}
          <Button variant="ghost" size="icon-sm" title={t('stop')} aria-label={t('stop')} disabled={!state.running} onClick={() => act('stop')}><Icon name="Stop" size={14} /></Button>
          <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
          <Button variant="ghost" size="icon-sm" title={t(fitted ? 'panel.fill' : 'panel.fit')} aria-label={t(fitted ? 'panel.fill' : 'panel.fit')}
            aria-pressed={fitted} disabled={!embedded} className={fitted ? 'bg-accent' : undefined} onClick={() => setFitted(!fitted)}>
            <Icon name={fitted ? 'Maximize' : 'FitScreen'} size={14} />
          </Button>
        </div>
      </div>
    </>,
  );
}
