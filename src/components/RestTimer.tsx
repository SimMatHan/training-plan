import { useLayoutEffect, useEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import { extendTimer, skipTimer, useTimer } from '../data/timer';
import { SecondaryButton, SmallButton } from '../ui/Button';
import { useFixedBottom } from '../lib/viewport';
import { Ring } from '../ui/Ring';

export const mmss = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Så langt skal pillen trækkes, før den skifter mellem lav og stor. */
const SWAP_AT = 36;

// Hvor fingeren sidst trykkede: pausen vokser ud af det ✓, der startede den.
let lastPress: { x: number; y: number; at: number } | undefined;
if (typeof window !== 'undefined') addEventListener('pointerdown', (e) => (lastPress = { x: e.clientX, y: e.clientY, at: Date.now() }), { capture: true, passive: true });

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Pausetimeren: en glaspille nederst, der vokser ud af ✓. Trækkes den op (eller trykkes der på tiden), kommer den store ring;
 * ned igen folder den sammen. Den dækker aldrig næste sæt: ligger `[data-next-set]` bag den, ruller siden det fri.
 */
export function RestTimer({ compact, onCompact, nextSet }: { compact: boolean; onCompact: (compact: boolean) => void; nextSet: string | undefined }) {
  const { state, remainingMs, finished } = useTimer();
  const { shift, keyboard, ref } = useFixedBottom();
  const glass = useRef<HTMLDivElement>(null);
  const from = useRef<number | null>(null);
  const dragged = useRef(false);
  const refocus = useRef(false);
  // Mens tastaturet er åbent, ville pillen dække felterne; tiden står i topbaren imens.
  const shown = !!state && !keyboard;

  useLayoutEffect(() => {
    const el = glass.current;
    if (!shown || !el) return;
    if (reduced() || !lastPress || Date.now() - lastPress.at > 800) return void el.animate([{ opacity: 0 }, { opacity: 1 }], 160);
    const r = el.getBoundingClientRect();
    const dx = lastPress.x - (r.left + r.width / 2);
    const dy = lastPress.y - (r.top + r.height / 2);
    el.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${48 / r.width}, ${48 / r.height})`, opacity: 0.5 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    el.firstElementChild?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], 240);
  }, [shown]);

  useEffect(() => {
    const el = glass.current;
    const next = document.querySelector('[data-next-set]');
    if (!shown || !el || !next) return;
    const hidden = next.getBoundingClientRect().bottom + 12 - (innerHeight - (el.offsetHeight + 34));
    if (hidden > 0) scrollBy({ top: hidden, behavior: reduced() ? 'auto' : 'smooth' });
  }, [shown, compact, nextSet]);

  // Knappen, der skifter størrelsen, er en ny, når den er skiftet: fokus følger med.
  useEffect(() => {
    if (refocus.current) glass.current?.querySelector('button')?.focus({ preventScroll: true });
    refocus.current = false;
  }, [compact]);

  if (!shown) return null;
  const progress = state.durationSec ? remainingMs / (state.durationSec * 1000) : 0;
  const time = finished ? '0:00' : mmss(remainingMs);
  const title = finished ? 'Pausen er slut' : 'Pause';

  const end = (e: PointerEvent, commit: boolean) => {
    const start = from.current;
    from.current = null;
    if (start === null || !glass.current) return;
    const dy = e.clientY - start;
    glass.current.style.transition = 'transform 200ms var(--ease)';
    glass.current.style.transform = '';
    if (commit && (compact ? dy < -SWAP_AT : dy > SWAP_AT)) onCompact(!compact);
  };
  const drag = {
    onPointerDown: (e: PointerEvent) => {
      dragged.current = false;
      if ((e.target as Element).closest('[data-action]')) return;
      from.current = e.clientY;
      if (glass.current) glass.current.style.transition = 'none';
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (from.current === null || !glass.current) return;
      const dy = e.clientY - from.current;
      if (Math.abs(dy) > 6 && !dragged.current) {
        dragged.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      // Følger fingeren den vej, den kan skifte; gør modstand den anden vej.
      if (dragged.current) glass.current.style.transform = `translateY(${(compact ? dy < 0 : dy > 0) ? dy * 0.6 : dy * 0.15}px)`;
    },
    onPointerUp: (e: PointerEvent) => end(e, true),
    onPointerCancel: (e: PointerEvent) => end(e, false),
  };
  const toggle = (children: ReactNode, className: string) => (
    <button
      type="button"
      onClick={(e) => {
        // Slutningen af et træk er ikke et tryk; Enter og mellemrum (detail 0) er.
        if (dragged.current && e.detail > 0) return;
        refocus.current = document.activeElement === e.currentTarget;
        onCompact(!compact);
      }}
      aria-expanded={!compact} aria-label={compact ? `Vis pausen stort, ${time} tilbage` : 'Fold pausetimeren sammen'}
      className={className}
    >
      {children}
    </button>
  );

  return (
    <div ref={ref} className="pb-pill pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 lg:left-[var(--nav-w)]" style={shift ? { translate: `0 ${shift}px` } : undefined}>
      <div
        ref={glass}
        role="timer"
        aria-live={finished ? 'assertive' : 'off'}
        aria-label={`${title}, ${time}`}
        {...drag}
        className="glass-bar pointer-events-auto mx-auto max-w-[544px] origin-center touch-none rounded-[36px] select-none lg:max-w-[672px]"
      >
        {compact ? (
          <div key="lav" className="flex h-18 items-center gap-2.5 pr-2.5 pl-3">
            {toggle(
              <>
                <Ring progress={progress} size={50} stroke={5} />
                <span className="min-w-0">
                  <span className="block truncate text-footnote leading-4 text-ink-2">{title}</span>
                  <span className="num block text-[26px] leading-[30px] font-bold">{time}</span>
                </span>
              </>,
              'flex h-full min-w-0 flex-1 items-center gap-2.5 text-left',
            )}
            {!finished && (
              <SmallButton data-action className="min-h-12 px-3.5" onClick={() => extendTimer(30)}>
                +30 s
              </SmallButton>
            )}
            <SmallButton data-action className="min-h-12 px-3.5" onClick={skipTimer}>
              {finished ? 'Luk' : 'Spring over'}
            </SmallButton>
          </div>
        ) : (
          <div key="stor" className="animate-fade px-4 pt-1 pb-4">
            {toggle(
              <>
                <span aria-hidden="true" className="mx-auto mt-1 mb-3 block h-[5px] w-9 rounded-full bg-ink-3/60" />
                <span className="mb-3 block truncate text-center text-secondary text-ink-2">{finished ? title : `Pause · ${state.label}`}</span>
                <Ring progress={progress} size={184} stroke={12} className="mx-auto">
                  <span className="num text-[48px] leading-none font-bold tracking-[-0.03em]">{time}</span>
                </Ring>
              </>,
              'block w-full',
            )}
            <div className="mt-5 flex gap-2">
              <SecondaryButton data-action onClick={skipTimer}>
                {finished ? 'Luk' : 'Spring over'}
              </SecondaryButton>
              <SecondaryButton data-action onClick={() => extendTimer(30)}>
                +30 s
              </SecondaryButton>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
