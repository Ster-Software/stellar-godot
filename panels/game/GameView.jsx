// The game's live picture, without a bezel or margin (as Stellar's DeviceScreen has for a phone): full bleed, filling
// its box edge to edge (the game itself takes the box's size, so its proportions match; while it follows a resize the
// picture stretches for a moment), or `fitted`: as large as fits with the game's proportions, centred on the panel's own background. Pointer gestures go back in the game's pixels, one after another so a
// drag's down, moves and up arrive in order; keys while it has focus (a click gives it focus).
import { useEffect, useRef, useState } from 'react';
import { ContextMenu } from 'stellar/ui';
import { fitPicture } from '../../shared/size.js';
import { usePointerLock } from './pointerLock.js';

export function useSize(ref) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

/** Runs tasks one after another; a failing one goes to onError and doesn't stop the rest. */
function useSerialQueue(onError) {
  const tail = useRef(Promise.resolve());
  const errors = useRef(onError);
  errors.current = onError;
  return (task) => {
    tail.current = tail.current.then(task).catch((error) => errors.current?.(error));
  };
}

/**
 * src: the picture's URL (an MJPEG stream; nothing: a black screen of the game's size, before it runs). screen: { width, height } of the game in pixels.
 * onPointer(phase, { x, y }): 'down', 'move' (at most one per frame), 'up'. onKey(event) → true when handled; onKeyUp.
 * overlay: over the whole box. fitted: the picture at the game's proportions instead of filling the box, on the
 * panel's own background. captured: the game wants the mouse (pointer lock, see
 * pointerLock.js), with onMotion(dx, dy) for its movement in game pixels. onPictureLost: the stream broke off.
 * menu: the items of a right-click menu on the picture (the game only gets the left button), or nothing.
 */
export function GameView({ src, screen, fitted = false, captured = false, onPointer, onMotion, onKey, onKeyUp, overlay, onError, onPictureLost, menu }) {
  const [menuAt, setMenuAt] = useState(null);
  const box = useRef(null);
  const area = useRef(null);
  const boxSize = useSize(box);
  const fit = fitted ? fitPicture(boxSize, screen) : null;
  const enqueue = useSerialQueue(onError);
  const down = useRef(false);
  const pending = useRef(null);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const lock = usePointerLock(area, { captured: captured && Boolean(onPointer), screen, send: enqueue, onMotion, onPointer, onError });

  const toGame = (event) => {
    const rect = area.current.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * screen.width;
    const y = ((event.clientY - rect.top) / rect.height) * screen.height;
    return { x: Math.min(screen.width - 1, Math.max(0, x)), y: Math.min(screen.height - 1, Math.max(0, y)) };
  };
  const send = (phase, point) => enqueue(() => onPointer?.(phase, point));
  const onPointerDown = (event) => {
    if (!onPointer) return;
    area.current.focus();
    if (lock.down(event)) return;
    if (event.button !== 0) return;
    area.current.setPointerCapture(event.pointerId);
    down.current = true;
    send('down', toGame(event));
  };
  const onPointerMove = (event) => {
    if (lock.move(event) || !down.current) return;
    pending.current = toGame(event);
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      if (pending.current && down.current) send('move', pending.current);
      pending.current = null;
    });
  };
  const onPointerUp = (event) => {
    if (lock.up(event) || !down.current) return;
    down.current = false;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    pending.current = null;
    send('up', toGame(event));
  };
  const onKeyDown = (event) => {
    let handled = false;
    try {
      handled = onKey?.(event) === true;
    } catch (error) {
      onError?.(error);
    }
    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  return (
    <div ref={box} className="absolute inset-0 flex items-center justify-center overflow-hidden">
      {(!fitted || fit) && (
        <div ref={area} tabIndex={onKey ? 0 : -1} onPointerDown={onPointerDown} onPointerMove={onPointerMove}
          onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onKeyDown={onKeyDown} onKeyUp={onKeyUp}
          onContextMenu={(e) => { e.preventDefault(); if (menu?.length && !lock.locked) setMenuAt({ x: e.clientX, y: e.clientY }); }}
          className={`${fitted ? 'relative flex-none' : 'absolute inset-0'} touch-none bg-black outline-none ${lock.locked ? 'cursor-none' : ''}`}
          style={fit ? { width: fit.width, height: fit.height } : undefined}>
          {src && (
            <img src={src} alt="" draggable={false} onError={() => (onPictureLost ? onPictureLost() : onError?.(new Error('Het beeld van het spel is weggevallen.')))}
              className="pointer-events-none block size-full select-none object-fill" />
          )}
        </div>
      )}
      {overlay && <div className="pointer-events-none absolute inset-0">{overlay}</div>}
      {menuAt && <ContextMenu at={menuAt} items={menu} onClose={() => setMenuAt(null)} />}
    </div>
  );
}
