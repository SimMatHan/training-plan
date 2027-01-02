import { Timer, X } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import type { SetLog, Workout } from '../../../shared/records.schema';
import { useTimer } from '../../data/timer';
import { useFixedBottom } from '../../lib/viewport';
import { illustrationFor } from '../../logic/illustrations';
import { isComplete, type ExerciseStep, type Progress } from '../../logic/progress';
import { durationOf, formatKg, volumeOf } from '../../logic/summary';
import { Figure } from '../../ui/Figure';
import { mmss } from '../RestTimer';

/** Det, scenen viser: den øvelse (eller det mobilitetspunkt), man er nået til. */
export interface StageItem {
  id: string;
  /** Navnet, som det står på siden. */
  label: string;
  /** "Sæt 2 af 3" eller "3 af 8". */
  status: string;
}

export interface LineStep extends Progress {
  key: string;
  label: string;
  mobility?: boolean;
  onJump: () => void;
}

/** Opdateres hvert sekund, så længe `live` er sand. */
function useNow(live: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live]);
  return now;
}

/** "4:05", "1:02:09". */
function clock(ms: number) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

const press = 'transition-transform duration-100 ease-ios active:scale-[.97]';

/**
 * Logningens topbar: luk, tid og volumen (styrke), Afslut. Hver knap er sit eget glas, mens scenen ses. Når siden er rullet forbi
 * den, ligger de på én glasbjælke (aldrig glas på glas) med den lave scene under: figuren, øvelsen og fremdriftslinjen.
 * Glasset er en flade bag teksten og ikke om den, for Safari på iPhone slørede ellers også bjælkens egen tekst.
 */
export function StageBar({
  back,
  workout,
  sets,
  compact,
  item,
  steps,
  current,
  sheen,
  onTime,
  onFinish,
  onFigure,
}: {
  /** Hvor luk fører hen. */
  back: string;
  workout: Workout;
  sets: SetLog[];
  compact: boolean;
  item: StageItem | undefined;
  steps: LineStep[];
  current: string | undefined;
  /** Tælles op ved en ny rekord: lysrefleksen løber én gang. */
  sheen: number;
  onTime: () => void;
  onFinish: () => void;
  onFigure?: () => void;
}) {
  const glass = compact ? 'bg-fill' : 'glass-float';
  const illustration = item && illustrationFor(item.id, item.label);
  return (
    <div className="sticky top-[calc(env(safe-area-inset-top)-12px)] z-20 -mx-4 h-0">
      <div aria-hidden="true" className={`absolute inset-x-0 top-0 h-[130px] rounded-b-card transition-[opacity,visibility] duration-150 ease-ios ${compact ? 'glass-bar visible opacity-100' : 'invisible opacity-0'}`} />
      <div className="relative flex items-center gap-2 px-4 pt-5">
        <Link href={back} aria-label="Luk træningen, den er gemt" className={`grid size-11 shrink-0 place-items-center rounded-full text-ink ${glass} ${press}`}>
          <X size={20} weight="bold" aria-hidden="true" />
        </Link>
        <TimeAndVolume workout={workout} sets={sets} className={glass} sheen={sheen} onClick={onTime} />
        <button type="button" onClick={onFinish} className={`h-11 shrink-0 rounded-full px-[18px] text-secondary font-semibold text-ink ${glass} ${press}`}>
          {workout.finished_at ? 'Afsluttet' : 'Afslut'}
        </button>
      </div>
      <div inert={!compact} className={`relative mt-2 flex h-11 items-center gap-3 px-4 transition-[opacity,visibility] duration-150 ease-ios ${compact ? 'visible opacity-100' : 'invisible opacity-0'}`}>
        {illustration && (
          <button type="button" onClick={onFigure} aria-label={`Se hvordan ${item.label} udføres`} className={`relative w-[55px] shrink-0 before:absolute before:-inset-y-1 before:inset-x-0 ${press}`}>
            <Figure illustration={illustration} label="" className="block h-11 w-[55px]" />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <p className="mb-1.5 flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-secondary font-semibold">{item?.label ?? 'Alle øvelser er lavet'}</span>
            {item && <span className="num shrink-0 text-footnote text-ink-2">{item.status}</span>}
          </p>
          <ProgressLine steps={steps} current={current} slim />
        </div>
      </div>
    </div>
  );
}

/** Tid og volumen. Trykket åbner pausetimeren; er tastaturet åbent, mens en pause kører, står pausen her i stedet. */
function TimeAndVolume({ workout, sets, className, sheen, onClick }: { workout: Workout; sets: SetLog[]; className: string; sheen: number; onClick: () => void }) {
  const ms = durationOf(workout, useNow(!workout.finished_at));
  const { state, remainingMs } = useTimer();
  const { keyboard } = useFixedBottom();
  const resting = keyboard && state?.workoutUuid === workout.uuid;
  const time = ms === null ? '–' : clock(ms);
  const volume = workout.type === 'styrke' ? formatKg(volumeOf(sets)) : null;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Pausetimer. Varighed ${time}${volume === null ? '' : `, volumen ${volume} kg`}`}
      className={`num relative flex h-11 min-w-0 flex-1 items-center justify-center gap-3.5 overflow-clip rounded-full px-3 text-headline text-ink ${className} ${press}`}
    >
      {sheen > 0 && <span key={sheen} aria-hidden="true" className="animate-sheen pointer-events-none absolute inset-y-0 left-0 w-1/3" />}
      {resting ? (
        <span>
          <span className="text-footnote font-normal text-ink-2">Pause</span> {mmss(remainingMs)}
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5">
          <Timer size={16} className="text-ink-2" aria-hidden="true" />
          {time}
        </span>
      )}
      {volume !== null && (
        <span className="whitespace-nowrap">
          <span key={volume} className="animate-roll inline-block">
            {volume}
          </span>{' '}
          <span className="text-footnote font-normal text-ink-2">kg</span>
        </span>
      )}
    </button>
  );
}

/** Scenen øverst: figuren for den øvelse, man er nået til. Ruller med siden; den lave udgave ligger i StageBar. */
export function Stage({ item, onFigure }: { item: StageItem | undefined; onFigure: () => void }) {
  const illustration = item && illustrationFor(item.id, item.label);
  return (
    <div className="relative h-[262px]">
      {illustration && (
        <button type="button" onClick={onFigure} aria-label={`Se hvordan ${item.label} udføres`} className="stage-figure absolute bottom-0 left-1/2 -ml-[118px] w-[236px]">
          <Figure key={item.id} illustration={illustration} label="" className="animate-fade block h-[189px] w-full" />
        </button>
      )}
    </div>
  );
}

/** Ét led til mobiliteten og ét pr. øvelse; leddet, man er ved, er bredere. Et tryk hopper til øvelsen. */
export function ProgressLine({ steps, current, slim = false }: { steps: LineStep[]; current: string | undefined; slim?: boolean }) {
  return (
    <div role="group" aria-label="Træningens dele" className="grid gap-1" style={{ gridTemplateColumns: steps.map((s) => (s.key === current ? 'minmax(0, 1.8fr)' : s.mobility ? 'minmax(0, 1.6fr)' : 'minmax(0, 1fr)')).join(' ') }}>
      {steps.map((s) => {
        const done = isComplete(s);
        const color = s.mobility ? 'var(--cat-mobility)' : 'var(--brand-pink)';
        const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
        const rest = s.key === current ? `color-mix(in srgb, ${color} 30%, transparent)` : 'var(--fill-strong)';
        return (
          <button
            key={s.key}
            type="button"
            onClick={s.onJump}
            aria-current={s.key === current ? 'step' : undefined}
            aria-label={`${s.label}, ${done ? 'lavet' : `${s.done} af ${s.total}`}`}
            className={`relative rounded-full before:absolute before:-inset-x-0.5 ${slim ? 'h-1.5 before:-top-[30px] before:-bottom-2' : 'h-2 before:-inset-y-[18px]'}`}
            style={{ background: done ? color : `linear-gradient(90deg, ${color} ${pct}%, ${rest} ${pct}%)` }}
          />
        );
      })}
    </div>
  );
}

/** Sand, når elementet er rullet op under topbaren. */
export function usePassed(top: number) {
  // Som tilstand: elementet kommer først, når træningen er læst.
  const [el, ref] = useState<HTMLDivElement | null>(null);
  const [passed, setPassed] = useState(false);
  useEffect(() => {
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setPassed(!e.isIntersecting && e.boundingClientRect.top < top), { rootMargin: `-${top}px 0px 0px 0px` });
    io.observe(el);
    return () => io.disconnect();
  }, [el, top]);
  return { ref, passed };
}

export const stepStatus = (s: ExerciseStep) => (s.nextSet === null ? 'Lavet' : `Sæt ${s.done + 1} af ${s.total}`);
