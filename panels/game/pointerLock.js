// Pointer lock for the Spel panel: when the game captures the mouse (Input.MOUSE_MODE_CAPTURED, as an FPS or a
// driving camera does), a click on the picture locks the pointer there: the cursor disappears and only how far it
// moves goes to the game, however far it goes. Esc gives it back (the browser does that itself), and so does the game
// freeing the mouse again. Unlocked, the picture behaves as before (clicks where you click).
import { useEffect, useRef, useState } from 'react';

/**
 * `area`: the picture's element. `captured`: whether the game wants the mouse. `screen`: the game's size in pixels.
 * `send(task)`: runs a call in order (GameView's queue). → { locked, down(event), move(event), up(event) }, each of the
 * three true when it handled the event (locked, or a click that locks).
 */
export function usePointerLock(area, { captured, screen, send, onMotion, onPointer, onError }) {
  const [locked, setLocked] = useState(false);
  const moved = useRef({ dx: 0, dy: 0 });
  const frame = useRef(0);

  useEffect(() => {
    const changed = () => setLocked(Boolean(area.current) && document.pointerLockElement === area.current);
    const failed = () => onError?.(new Error('De muis kon niet in het spel vastgezet worden.'));
    document.addEventListener('pointerlockchange', changed);
    document.addEventListener('pointerlockerror', failed);
    return () => {
      document.removeEventListener('pointerlockchange', changed);
      document.removeEventListener('pointerlockerror', failed);
      cancelAnimationFrame(frame.current);
    };
  }, [area, onError]);

  // The game freed the mouse (or the panel stops): the pointer is let go.
  useEffect(() => {
    if (!captured && area.current && document.pointerLockElement === area.current) document.exitPointerLock();
  }, [captured, area]);
  useEffect(() => () => { if (area.current && document.pointerLockElement === area.current) document.exitPointerLock(); }, [area]);

  const middle = () => ({ x: screen.width / 2, y: screen.height / 2 });
  return {
    locked,
    down(event) {
      if (locked) {
        send(() => onPointer?.('down', middle()));
        return true;
      }
      if (!captured || event.button !== 0) return false;
      // This click only takes the mouse; the game gets the next ones.
      Promise.resolve(area.current?.requestPointerLock()).catch(() => {});
      return true;
    },
    move(event) {
      if (!locked) return false;
      const rect = area.current.getBoundingClientRect();
      moved.current.dx += event.movementX * (screen.width / Math.max(rect.width, 1));
      moved.current.dy += event.movementY * (screen.height / Math.max(rect.height, 1));
      if (!frame.current) {
        frame.current = requestAnimationFrame(() => {
          frame.current = 0;
          const { dx, dy } = moved.current;
          moved.current = { dx: 0, dy: 0 };
          if (dx || dy) send(() => onMotion?.(dx, dy));
        });
      }
      return true;
    },
    up() {
      if (!locked) return false;
      send(() => onPointer?.('up', middle()));
      return true;
    },
  };
}
