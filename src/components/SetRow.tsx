import { Check, Play, Stop } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import type { ExerciseKind } from '../../shared/plan.schema';
import type { SetLog } from '../../shared/records.schema';
import type { SetRow as Row } from '../../shared/resolve';
import type { Ghost } from '../logic/lastTime';
import { cueSetClock } from '../data/timer';
import { formatDecimal } from '../logic/numbers';

export type SetValues = Pick<SetLog, 'weight_kg' | 'reps' | 'seconds'>;
type Patch = Partial<SetValues & Pick<SetLog, 'done'>>;
type Field = keyof SetValues;

const sideName = (side: Row['side']) => (side === 'H' ? 'Højre' : side === 'V' ? 'Venstre' : '');

export function describeSet(v: SetValues, kind: ExerciseKind) {
  if (kind === 'time') return v.seconds != null ? `${v.seconds} sek` : '–';
  const reps = v.reps != null ? `${v.reps} reps` : '–';
  return kind === 'weight_reps' && v.weight_kg != null ? `${formatDecimal(v.weight_kg)} kg × ${v.reps ?? '–'}` : reps;
}

/** Felterne en øvelse logger: kg og reps, kun reps, eller sekunder. */
export const fieldsOf = (kind: ExerciseKind): Field[] => (kind === 'time' ? ['seconds'] : kind === 'weight_reps' ? ['weight_kg', 'reps'] : ['reps']);

/** Kolonnerne i sættabellen: sæt, sidst, felterne (tidsøvelser: sekunder og uret) og ✓. Felterne er lidt smallere under 390 px. */
export const gridOf = (kind: ExerciseKind) =>
  kind === 'time'
    ? 'grid-cols-[32px_minmax(0,1fr)_clamp(56px,17.4vw,68px)_48px_48px]'
    : fieldsOf(kind).length === 2
      ? 'grid-cols-[32px_minmax(0,1fr)_clamp(56px,17.4vw,68px)_clamp(50px,15.4vw,60px)_48px]'
      : 'grid-cols-[32px_minmax(0,1fr)_clamp(56px,17.4vw,68px)_48px]';

/** Nedtælling før uret starter, så man kan komme i position. */
const LEAD_IN_MS = 3000;

const text = (v: number | null) => (v == null ? '' : formatDecimal(v));

/** "12,5" eller "12.5" → 12.5. Tomt eller ugyldigt → null. Reps og sekunder er hele tal. */
function parse(s: string, field: Field): number | null {
  const n = Number(s.trim().replace(',', '.'));
  if (!s.trim() || !Number.isFinite(n) || n < 0) return null;
  return field === 'weight_kg' ? Math.round(n * 100) / 100 : Math.round(n);
}

/** Det felterne foreslår (gråt): sidste gang, ellers planens mål. */
function suggested(ghost: Ghost | undefined, row: Row): SetValues {
  return {
    weight_kg: ghost?.weight_kg ?? null,
    reps: ghost?.reps ?? row.reps?.max ?? null,
    seconds: ghost?.seconds ?? row.seconds?.max ?? null,
  };
}

/**
 * Ét sæt som en række i tabellen: sætnummer, hvad sættet var sidst, felter og ✓. Felterne er
 * tomme med sidste gangs tal (ellers målet) som forslag, så et sæt magen til sidst er ét tryk på ✓
 * uden tastatur. Næste sæt har kant og fremhævet ✓, og forslaget står så tydeligt som det, ✓ gemmer.
 * Et færdigt sæt får grøn baggrund.
 */
export function SetRow({ row, kind, log, ghost, previous, next = false, record = false, onPatch, onDone }: {
  row: Row;
  kind: ExerciseKind;
  log: SetLog | undefined;
  ghost: Ghost | undefined;
  /** Sættet sidste gang, fx "50 kg × 8". */
  previous?: string;
  /** Det sæt, man er nået til. */
  next?: boolean;
  /** Sættet er dagens nye rekord. */
  record?: boolean;
  onPatch: (p: Patch) => void;
  /** ✓: gemmer tallene (de skrevne, ellers de foreslåede) sammen med done. */
  onDone: (done: boolean, values: SetValues) => void;
}) {
  const fields = fieldsOf(kind);
  const [input, setInput] = useState(() => ({ weight_kg: text(log?.weight_kg ?? null), reps: text(log?.reps ?? null), seconds: text(log?.seconds ?? null) }));
  // Optimistisk ✓, så to hurtige tryk ikke læser en forældet værdi.
  const [done, setDone] = useState(!!log?.done);
  useEffect(() => setDone(!!log?.done), [log?.done]);
  // Nyt fra databasen (fx "Samme som sidst" eller sync).
  useEffect(
    () => setInput({ weight_kg: text(log?.weight_kg ?? null), reps: text(log?.reps ?? null), seconds: text(log?.seconds ?? null) }),
    [log?.weight_kg, log?.reps, log?.seconds],
  );

  const hint = suggested(ghost, row);
  const name = `Sæt ${row.setNo}${row.side ? ` ${sideName(row.side).toLowerCase()}` : ''}`;
  const unit: Record<Field, string> = { weight_kg: 'kg', reps: 'reps', seconds: 'sekunder' };

  const commit = (field: Field) => {
    const value = parse(input[field], field);
    if (value !== (log?.[field] ?? null)) onPatch({ [field]: value });
    setInput((i) => ({ ...i, [field]: text(value) }));
  };

  // Sætuseret (tidsøvelser): 3 sek. til at komme i position, så nedtælling fra målet. Uden mål
  // tæller det op, til man stopper. Når målet er nået, logges sættet som færdigt.
  const [clock, setClock] = useState<{ startsAt: number; target: number | null } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const cancelCues = useRef<() => void>(undefined);
  useEffect(() => {
    if (!clock) return;
    const tick = () => setNow(Date.now());
    const id = setInterval(tick, 200);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [clock]);
  useEffect(() => () => cancelCues.current?.(), []);
  const elapsedMs = clock ? now - clock.startsAt : 0;

  const startClock = () => {
    const target = parse(input.seconds, 'seconds') ?? log?.seconds ?? hint.seconds;
    const t = target && target > 0 ? target : null;
    const startsAt = Date.now() + LEAD_IN_MS;
    cancelCues.current = cueSetClock(startsAt, t ? startsAt + t * 1000 : null);
    setNow(Date.now());
    setClock({ startsAt, target: t });
  };

  const finish = (seconds: number, markDone: boolean) => {
    cancelCues.current?.();
    setClock(null);
    if (seconds <= 0) return;
    setInput((i) => ({ ...i, seconds: text(seconds) }));
    if (markDone) {
      setDone(true);
      onDone(true, { weight_kg: log?.weight_kg ?? null, reps: log?.reps ?? null, seconds });
    } else onPatch({ seconds });
  };

  // Målet er nået.
  useEffect(() => {
    if (clock?.target != null && elapsedMs >= clock.target * 1000) finish(clock.target, true);
  });

  /** Stop: med mål gemmes tiden indtil nu (ikke færdigt); uden mål er sættet færdigt. */
  const stopClock = () => {
    if (clock) finish(Math.floor(Math.max(0, elapsedMs) / 1000), clock.target == null);
  };

  const clockText = !clock
    ? ''
    : elapsedMs < 0
      ? String(Math.ceil(-elapsedMs / 1000))
      : String(clock.target != null ? Math.max(0, Math.ceil(clock.target - elapsedMs / 1000)) : Math.floor(elapsedMs / 1000));

  const toggle = () => {
    const pick = (f: Field) => parse(input[f], f) ?? (log?.[f] ?? hint[f]);
    const values: SetValues = { weight_kg: pick('weight_kg'), reps: pick('reps'), seconds: pick('seconds') };
    setDone(!done);
    onDone(!done, values);
  };

  const dim = row.optional && !log;
  const edge = next ? 'border-[1.5px] border-ink/40' : 'border-[1.5px] border-transparent';
  return (
    <li data-next-set={next ? '' : undefined} className={`grid ${gridOf(kind)} items-center gap-x-2 px-3 py-1.5 transition-colors duration-200 ease-ios ${done ? 'bg-status-green/15' : ''}`}>
      <span className={`num flex flex-col items-center text-center text-headline ${dim ? 'opacity-60' : ''}`}>
        {row.setNo}
        {row.side && <span className="text-caption font-normal text-ink-2">{sideName(row.side).toLowerCase()}</span>}
        {(row.optional || row.extra) && <span className="text-caption font-normal text-ink-2">{row.extra ? 'ekstra' : 'valgfri'}</span>}
      </span>
      <span className={`num text-ink-2 ${previous?.includes(' / ') ? 'text-footnote leading-4' : 'text-secondary'}`}>
        {/* Var siderne forskellige, får de hver sin linje. */}
        {(previous ?? '–').split(' / ').map((line) => (
          <span key={line} className="block">
            {line}
          </span>
        ))}
        {record && <span className="animate-roll block text-footnote font-semibold text-brand-ink">Ny rekord</span>}
      </span>
      {fields.map((f) =>
        clock && f === 'seconds' ? (
          <span
            key={f}
            role="timer"
            aria-label={elapsedMs < 0 ? `Starter om ${clockText}` : `${clockText} sekunder`}
            className={`num grid h-12 place-items-center rounded-field text-[20px] font-semibold ${elapsedMs < 0 ? 'bg-fill text-ink-2' : 'bg-ink text-surface'}`}
          >
            {clockText}
          </span>
        ) : (
          <input
            key={f}
            type="text"
            inputMode={f === 'weight_kg' ? 'decimal' : 'numeric'}
            enterKeyHint="done"
            autoComplete="off"
            aria-label={`${name}, ${unit[f]}`}
            placeholder={text(hint[f]) || '–'}
            value={input[f]}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setInput((i) => ({ ...i, [f]: e.target.value }))}
            onBlur={() => commit(f)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className={`num h-12 w-full min-w-0 rounded-field bg-fill p-0 text-center text-[20px] font-semibold ${edge} ${next ? 'placeholder:text-ink' : ''}`}
          />
        ),
      )}
      {kind === 'time' && (
        <button
          type="button"
          aria-label={`${clock ? 'Stop' : 'Start'} uret, ${name.toLowerCase()}`}
          onClick={clock ? stopClock : startClock}
          className={`grid size-12 place-items-center rounded-full transition-[background-color,transform] duration-100 ease-ios active:scale-[.97] ${clock ? 'bg-ink text-surface' : 'bg-fill text-ink'}`}
        >
          {clock ? <Stop size={18} weight="fill" aria-hidden="true" /> : <Play size={18} weight="fill" aria-hidden="true" />}
        </button>
      )}
      <button
        type="button"
        aria-pressed={done}
        aria-label={`${name} færdigt`}
        onClick={toggle}
        className={`grid size-12 place-items-center rounded-full transition-[background-color,transform] duration-100 ease-ios active:scale-[.97] ${done ? 'animate-pop bg-status-green text-on-status-green' : next ? 'bg-ink text-surface' : 'bg-fill text-ink-3'}`}
      >
        <Check size={22} weight="bold" aria-hidden="true" />
      </button>
    </li>
  );
}
