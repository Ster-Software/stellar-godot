// The sound button in the Spel panel's toolbar: a click turns the game's sound off or on, hovering it (or focusing
// it with the keyboard) opens a slider above it for the volume. Both go to the game through main.mjs (mute, volume)
// and are kept by its session for the next game, Herstarten included.
import { useEffect, useState } from 'react';
import { useT } from 'stellar';
import { Button, Icon } from 'stellar/ui';

const PERCENT = 100;

/** The icon for the sound as it is: off (muted or at 0) or on. */
const soundIcon = (muted, volume) => (muted || volume === 0 ? 'VolumeOff' : 'Volume');

/**
 * `muted` and `volume` (0–1) as the game's session says; `onMute(muted)` and `onVolume(volume)` change them. While the
 * slider is dragged it shows its own value, not the next poll's. Moving it while muted turns the sound on again.
 */
export function VolumeControl({ muted, volume, onMute, onVolume }) {
  const t = useT();
  const [dragging, setDragging] = useState(false);
  const [shown, setShown] = useState(volume);
  useEffect(() => { if (!dragging) setShown(volume); }, [volume, dragging]);
  const label = t(muted ? 'panel.unmute' : 'panel.mute');
  const percent = Math.round(shown * PERCENT);
  const slide = (event) => {
    const next = Number(event.target.value) / PERCENT;
    setShown(next);
    onVolume(next);
    if (muted && next > 0) onMute(false);
  };
  return (
    <div className="group/volume relative flex">
      {/* Above the button, with room under it so the pointer can move up to it without it closing. */}
      <div className="absolute bottom-full left-1/2 hidden -translate-x-1/2 pb-2 group-hover/volume:flex group-focus-within/volume:flex">
        <div className="flex items-center gap-2 rounded-lg border bg-popover px-2.5 py-2 shadow-xl">
          <input type="range" min={0} max={PERCENT} step={1} value={muted ? 0 : percent}
            aria-label={t('panel.volume')} aria-valuetext={`${percent}%`}
            className="h-1 w-24 cursor-pointer accent-(--primary)"
            onChange={slide}
            onPointerDown={() => setDragging(true)} onPointerUp={() => setDragging(false)} onBlur={() => setDragging(false)} />
          <span className="w-8 text-right text-xs text-muted-foreground tabular-nums">{muted ? '0%' : `${percent}%`}</span>
        </div>
      </div>
      <Button variant="ghost" size="icon-sm" title={label} aria-label={label} aria-pressed={muted}
        className={muted ? 'bg-accent' : undefined} onClick={() => onMute(!muted)}>
        <Icon name={soundIcon(muted, shown)} size={14} />
      </Button>
    </div>
  );
}
