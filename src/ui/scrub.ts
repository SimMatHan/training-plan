// Træk langs en kurve: fingeren vælger det nærmeste punkt. Lodret scroll virker stadig (touch-action: pan-y), og piletaster
// gør det samme for tastatur og VoiceOver.
import { useRef, type KeyboardEvent, type PointerEvent } from 'react';

/** Et træk begynder ikke helt ude ved kanten: der er telefonens egen "tilbage". */
const EDGE = 24;
/** Så langt skal fingeren flyttes vandret, før det er et træk og ikke en scroll. */
const SLOP = 6;

/**
 * Egenskaber til det felt, der ligger over grafen. `at` finder punktet ud fra positionen i feltet; `text` læses op.
 * Mus og tryk vælger med det samme; en finger først, når den trækker vandret eller trykker.
 */
export function useScrub({ count, selected, at, onPick, label, text }: { count: number; selected: number; at: (x: number, y: number) => number; onPick: (i: number) => void; label: string; text: string }) {
  const start = useRef<{ x: number; y: number; on: boolean } | null>(null);
  const pick = (e: { clientX: number; clientY: number; currentTarget: HTMLElement }) => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = at(e.clientX - box.left, e.clientY - box.top);
    if (i >= 0 && i !== selected) onPick(i);
  };
  return {
    role: 'slider',
    tabIndex: 0,
    'aria-label': label,
    'aria-valuemin': 1,
    'aria-valuemax': count,
    'aria-valuenow': Math.max(1, selected + 1),
    'aria-valuetext': text,
    style: { touchAction: 'pan-y' },
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      start.current = e.pointerType === 'touch' && (e.clientX < EDGE || e.clientX > innerWidth - EDGE) ? null : { x: e.clientX, y: e.clientY, on: false };
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse') return pick(e);
      const s = start.current;
      if (!s || !e.isPrimary) return;
      s.on ||= Math.abs(e.clientX - s.x) > SLOP && Math.abs(e.clientX - s.x) > Math.abs(e.clientY - s.y);
      if (s.on) pick(e);
    },
    onPointerUp: () => (start.current = null),
    onPointerCancel: () => (start.current = null),
    onClick: pick,
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      const to = { ArrowLeft: selected - 1, ArrowDown: selected - 1, ArrowRight: selected + 1, ArrowUp: selected + 1, Home: 0, End: count - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      onPick(Math.min(count - 1, Math.max(0, to)));
    },
  } as const;
}
