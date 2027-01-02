import { Minus, Plus } from '@phosphor-icons/react';
import { useId, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import type { PainLight } from '../../shared/painRules';

const MAX = 10;
const THUMB = 44;
const PAD = 6;
/** Så langt skal fingeren flytte sig vandret, før det er et træk og ikke begyndelsen på et lodret scroll. */
const SLOP = 4;

const TRACK: Partial<Record<PainLight, string>> = { grøn: 'bg-status-green', gul: 'bg-status-yellow', rød: 'bg-status-red' };

const clamp = (v: number) => Math.min(MAX, Math.max(0, v));
const roundButton =
  'grid size-11 shrink-0 place-items-center rounded-full bg-fill text-ink transition-transform duration-100 ease-ios select-none active:scale-[.97] disabled:opacity-40';

/**
 * Smerteskalaen 0–10: én skyder på 56 px med − og + på 44 px. Intet er valgt på forhånd: skyderen er grå, til man trækker,
 * trykker eller bruger knapperne, og `value` er null til da. Et lodret scroll, der begynder på skyderen, vælger intet.
 * `light` giver farven (shared/painRules.ts); `words` siger det samme i ord under skyderen.
 */
export function ScoreSlider({
  label,
  value,
  onChange,
  light,
  words,
  disabled = false,
}: {
  label: ReactNode;
  value: number | null;
  onChange: (v: number) => void;
  /** Farven for den valgte score. */
  light?: PainLight;
  /** Scoren i ord, fx "normal ømhed". */
  words?: ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  const track = useRef<HTMLDivElement>(null);
  const start = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const at = value ?? 0;
  const position = `calc(${PAD}px + (100% - ${THUMB + 2 * PAD}px) * ${at / MAX})`;

  const fromX = (x: number) => {
    const r = track.current!.getBoundingClientRect();
    return clamp(Math.round(((x - r.left - PAD - THUMB / 2) / (r.width - THUMB - 2 * PAD)) * MAX));
  };
  const set = (v: number) => v !== value && onChange(v);
  const release = (e: PointerEvent, commit: boolean) => {
    if (start.current !== null && commit) set(fromX(e.clientX));
    start.current = null;
    setDragging(false);
  };

  return (
    <div role="group" aria-labelledby={id}>
      <div className="mb-3 flex min-h-14 items-center justify-between gap-4">
        <p id={id} className="max-w-[240px] text-[20px] leading-[26px] font-bold text-balance">
          {label}
        </p>
        {value !== null && (
          <p aria-hidden="true" className="num shrink-0 text-[44px] leading-[44px] font-bold">
            {value}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        <button type="button" aria-label="Én lavere" disabled={disabled} onClick={() => set(clamp(at - 1))} className={roundButton}>
          <Minus size={20} weight="bold" aria-hidden="true" />
        </button>
        <div
          ref={track}
          onPointerDown={(e) => {
            if (disabled || e.button !== 0) return;
            start.current = e.clientX;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (start.current === null || (!dragging && Math.abs(e.clientX - start.current) < SLOP)) return;
            setDragging(true);
            set(fromX(e.clientX));
          }}
          onPointerUp={(e) => release(e, true)}
          onPointerCancel={(e) => release(e, false)}
          className="relative h-14 min-w-0 flex-1 cursor-pointer touch-pan-y overflow-hidden rounded-full bg-fill select-none has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-red"
        >
          {value !== null && (
            <div aria-hidden="true" className={`absolute inset-y-0 left-0 rounded-full ${(light && TRACK[light]) ?? 'bg-ink-3'}`} style={{ width: `calc(${position} + ${THUMB + PAD}px)` }} />
          )}
          {/* Tastatur og skærmlæser: et rigtigt range-felt. Fingeren styres af rammen omkring det. */}
          <input
            type="range"
            min={0}
            max={MAX}
            step={1}
            value={at}
            disabled={disabled}
            aria-labelledby={id}
            aria-valuetext={value === null ? 'Ikke valgt' : `${value} af ${MAX}`}
            onChange={(e) => set(Number(e.target.value))}
            className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
          />
          <span aria-hidden="true" className={`absolute top-1.5 size-11 rounded-full shadow-pill ${value === null ? 'bg-ink-3' : 'bg-on-brand'}`} style={{ left: position }} />
        </div>
        <button type="button" aria-label="Én højere" disabled={disabled} onClick={() => set(clamp(at + 1))} className={roundButton}>
          <Plus size={20} weight="bold" aria-hidden="true" />
        </button>
      </div>
      <p aria-live="polite" className="mt-3 text-secondary text-ink-2">
        {value === null ? 'Ikke valgt endnu. Træk, eller brug minus og plus.' : words}
      </p>
    </div>
  );
}
