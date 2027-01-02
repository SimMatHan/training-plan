import { ArrowDown, ArrowUp, ChartLineUp, Copy, DotsThree, Minus, Plus, Swap, Trash } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { exerciseChoices } from '../../shared/choices';
import type { Exercise, Plan } from '../../shared/plan.schema';
import { findPlannedDose, readyForMoreWeight } from '../../shared/progression';
import type { ExerciseNote, SetLog } from '../../shared/records.schema';
import { formatDose, formatIntensity, formatRange, getExercise, setRows, type ResolvedExercise } from '../../shared/resolve';
import { useExerciseHistory } from '../data/history';
import { startTimer } from '../data/timer';
import { deleteRecord } from '../data/records';
import { upsertExerciseNote, upsertSet, useLastTime } from '../data/workouts';
import { extraSetRows, nextSetNo, sidesOf } from '../logic/extras';
import { ghostFor, previousSet } from '../logic/lastTime';
import { formatDecimal } from '../logic/numbers';
import { restAfter } from '../logic/rest';
import { bestScore, bestSet, setScore } from '../logic/wheel';
import { smallButton } from '../ui/Button';
import { NoteField } from './NoteField';
import { ExerciseIllustration } from './ExerciseIllustration';
import { RpePicker } from './RpePicker';
import { usePerSidePref } from '../data/sidePrefs';
import { keptRows, type Layout } from '../logic/layout';
import { sidesDiffer, toRounds, type Round } from '../logic/rounds';
import { Switch } from '../ui/Field';
import { InsetList, InsetRow } from '../ui/InsetList';
import { Segmented } from '../ui/Segmented';
import { Sheet } from '../ui/Sheet';
import { fieldsOf, gridOf, SetRow } from './SetRow';

/** "1:30", "45 s". */
const restText = (sec: number) => (sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : `${sec} s`);

const COLUMN: Record<ReturnType<typeof fieldsOf>[number], string> = { weight_kg: 'Kg', reps: 'Reps', seconds: 'Sek' };

/** Øvelsens navn uden det, der står i parentes; parentesen står under tabellen. */
export const splitLabel = (label: string) => ({ name: label.replace(/\s*\(.*?\)/g, '').trim() || label, aside: [...label.matchAll(/\((.*?)\)/g)].map((m) => m[1]).join(', ') });

/** Lille pille under sættene: note, RPE. */
function Chip({ children, onClick, pressed }: { children: ReactNode; onClick: () => void; pressed: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={pressed}
      className={`num h-11 rounded-full px-3 text-secondary font-semibold whitespace-nowrap transition-[background-color,transform] duration-100 ease-ios active:scale-[.97] ${pressed ? 'bg-ink text-surface' : 'bg-fill text-ink'}`}
    >
      {children}
    </button>
  );
}

const stepButton = 'grid size-11 place-items-center rounded-full text-ink transition-transform duration-100 ease-ios active:scale-[.97] disabled:opacity-30';

/**
 * Én øvelse i logningen: navnet og målet, sættene som en tabel (sæt · sidst · kg · reps · ✓), og under den antal sæt, note, RPE
 * og ⋯-menuen med resten (samme som sidst, alternativ, pr. side, flyt op/ned, fjern). Nederst figuren med udførelsen.
 */
export function ExerciseBlock({
  plan,
  workoutUuid,
  resolved,
  sets,
  notes,
  supersetFirst,
  no,
  count,
  active,
  onRecord,
  onRemove,
  removed,
  onRemovedChange,
  superset = false,
  onMoveUp,
  onMoveDown,
}: {
  plan: Plan;
  workoutUuid: string;
  resolved: ResolvedExercise;
  sets: SetLog[];
  notes: ExerciseNote[];
  supersetFirst: boolean;
  /** Øvelsens nummer i træningen, og hvor mange der er. */
  no: number;
  count: number;
  /** Det er den øvelse, man er nået til: dens næste sæt fremhæves. */
  active: boolean;
  /** Et sæt slog lige rekorden. */
  onRecord?: () => void;
  /** En øvelse ud over planen: fjerner den fra træningen. */
  onRemove?: () => void;
  /** Planlagte sæt fjernet i dag, pr. øvelse. */
  removed?: Layout['removed'];
  /** Fjerner (true) eller sætter et planlagt sæt tilbage (false) i dagens træning. */
  onRemovedChange?: (exerciseId: string, setNo: number, remove: boolean) => Promise<unknown>;
  /** Øvelsen er en del af et superset: flyt op/ned flytter hele supersettet. */
  superset?: boolean;
  /** Flyt øvelsen (pladsen) én op eller ned i dagens rækkefølge. Mangler øverst/nederst. */
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const alt = resolved.planned.alternative;
  const altExercise = alt && getExercise(plan, alt.exerciseId);
  const [useAlt, setUseAlt] = useState(() => !!alt && sets.some((s) => s.exercise_id === alt.exerciseId));
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState<'note' | 'rpe' | null>(null);

  const exercise: Exercise = useAlt && altExercise ? altExercise : resolved.exercise;
  const dose = useAlt && alt ? alt.dose : resolved.planned.dose;
  const label = useAlt && alt ? (alt.label ?? altExercise!.name) : resolved.label;
  const allPlanned = useAlt ? setRows(exercise, dose) : resolved.rows;
  // Planens sæt, undtagen dem der er fjernet i dag.
  const removedHere = removed?.[exercise.id] ?? [];
  const plannedRows = keptRows(allPlanned, removedHere);
  const mine = sets.filter((s) => s.exercise_id === exercise.id);
  // Planens sæt og de sæt, der er tilføjet ud over planen i denne træning.
  const extraRows = extraSetRows(allPlanned, mine, exercise, dose);
  const rows = [...plannedRows, ...extraRows];
  const note = notes.find((n) => n.exercise_id === exercise.id);
  // "Kabelrows eller håndvægtsrows": vælg hvilken der tages i dag, så "sidst" og forslagene følger den.
  const choices = exerciseChoices(label);
  const variant = choices.length && note?.variant && choices.includes(note.variant) ? note.variant : null;
  const last = useLastTime(exercise.id, workoutUuid, variant);
  const history = useExerciseHistory(exercise.id);

  const logFor = (side: string | null, setNo: number) => mine.find((s) => s.side === side && s.set_no === setNo);
  const key = (side: SetLog['side'], setNo: number) => ({ workoutUuid, exerciseId: exercise.id, side, setNo });

  // Ensidige øvelser logges som runder (begge sider på én gang), medmindre kontakten er slået til,
  // eller dagens log allerede har forskellige tal på siderne.
  const [perSidePref, setPerSidePref] = usePerSidePref(exercise.id);
  const differs = exercise.perSide && sidesDiffer(mine);
  const perSide = exercise.perSide && (perSidePref || differs);
  const rounds = perSide ? rows.map((row) => ({ setNo: row.setNo, rows: [row], optional: row.optional })) : toRounds(rows);
  /** En runde er færdig, når alle dens sider er. Tallene vises fra første side. */
  const roundLog = (round: Round): SetLog | undefined => {
    const logs = round.rows.map((r) => logFor(r.side, r.setNo));
    const first = logs.find(Boolean);
    return first && { ...first, done: logs.every((l) => l?.done) };
  };

  // "Klar til mere vægt": sidste gang ramte alle sæt toppen af intervallet ved RPE ≤ planens mål.
  const lastPlan = last && findPlannedDose(plan, last.workout.planned_session_id, last.workout.week_no, exercise.id);
  const ready = !!last && !!lastPlan && readyForMoreWeight(lastPlan.exercise, lastPlan.dose, last.sets, last.rpe);

  // Ny rekord: et færdigt sæt i dag slår alle tidligere sæt (vægt × reps, ellers reps/sekunder).
  const doneToday = mine.filter((s) => s.done);
  const before = bestScore((history ?? []).filter((e) => e.workoutUuid !== workoutUuid && (!variant || e.variant === variant)).flatMap((e) => e.sets), exercise.kind);
  const best = before != null && before > 0 ? bestSet(doneToday, exercise.kind) : undefined;
  const record = best && setScore(best, exercise.kind) > before! ? best : undefined;
  // Kun når rekorden bliver sat, ikke når siden åbnes med den.
  const wasRecord = useRef<boolean | null>(null);
  useEffect(() => {
    if (history === undefined) return;
    if (wasRecord.current === false && record) onRecord?.();
    wasRecord.current = !!record;
  }, [history === undefined, !!record]);

  const meta = [formatDose(exercise, dose), formatIntensity(dose)].filter(Boolean).join(' · ');
  const intensity = dose.intensity?.kind === 'rpe' ? formatRange(dose.intensity) : undefined;
  const canCopy = !!last && plannedRows.some((r) => !logFor(r.side, r.setNo)?.done && ghostFor(last, r.side, r.setNo));
  const fields = fieldsOf(exercise.kind);
  const nextRound = active ? rounds.find((r) => !r.optional && !roundLog(r)?.done) : undefined;
  const { name, aside } = splitLabel(label);
  const historyHref = `/historik/oevelse/${encodeURIComponent(exercise.id)}`;
  const cue = !useAlt && resolved.planned.cue;

  /**
   * Et sæt mere: er et af planens sæt fjernet i dag, kommer det første af dem tilbage; ellers et
   * tomt sæt ud over planen, med sidste gangs tal som forslag.
   */
  async function addSet() {
    const restore = removedHere[0];
    if (restore != null && onRemovedChange) return void (await onRemovedChange(exercise.id, restore, false));
    const setNo = nextSetNo(allPlanned, mine, exercise.id);
    await Promise.all(sidesOf(exercise, dose).map((side) => upsertSet(key(side, setNo), { done: false, weight_kg: null, reps: null, seconds: null })));
  }

  // Der er altid mindst ét sæt tilbage; planens sæt kan kun fjernes, når der kan gemmes.
  const lastRow = rows.at(-1);
  const canRemoveSet = new Set(rows.map((r) => r.setNo)).size > 1 && !!lastRow && (lastRow.extra || !!onRemovedChange);

  /** Fjerner det sidste sæt: et ekstra sæt slettes, et af planens sæt springes over i dag. */
  async function removeSet() {
    if (!canRemoveSet || !lastRow) return;
    const setNo = lastRow.setNo;
    const logs = mine.filter((s) => s.set_no === setNo);
    if (logs.some((s) => s.done) && !confirm(`Fjerne sæt ${setNo}? Det er logget.`)) return;
    await Promise.all(logs.map((s) => deleteRecord('set_logs', s.uuid)));
    if (!lastRow.extra) await onRemovedChange!(exercise.id, setNo, true);
  }

  /** Alle ufærdige sæt som sidst, markeret færdige. */
  function sameAsLast() {
    for (const r of plannedRows) {
      const g = ghostFor(last, r.side, r.setNo);
      if (!g || logFor(r.side, r.setNo)?.done || r.optional) continue;
      void upsertSet(key(r.side, r.setNo), { weight_kg: g.weight_kg, reps: g.reps, seconds: g.seconds, done: true });
    }
  }

  const act = (fn: () => void) => () => {
    setMenu(false);
    fn();
  };

  return (
    <article aria-label={label} className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-card-title break-words max-[389px]:text-[24px] max-[389px]:leading-[30px]">{name}</h2>
          <p className="num mt-0.5 text-secondary text-ink-2">
            Øvelse {no} af {count} · {meta}
          </p>
        </div>
        <Link href={historyHref} aria-label={`Historik for ${label}`} className={smallButton('secondary', 'shrink-0')}>
          Historik
        </Link>
      </div>

      {choices.length > 0 && (
        <div>
          <Segmented
            label={`Hvilken ${label.toLowerCase()} i dag`}
            options={choices.map((c) => ({ value: c, label: c }))}
            value={variant ?? ''}
            onChange={(v) => void upsertExerciseNote(workoutUuid, exercise.id, { variant: v })}
          />
          {!variant && last?.variant && <p className="mt-1 px-1 text-footnote text-ink-2">Sidst: {last.variant}</p>}
        </div>
      )}
      {ready && (
        <p className="-my-1 flex items-center gap-1.5 text-secondary font-semibold">
          <ArrowUp size={16} weight="bold" className="text-status-green" aria-hidden="true" /> Klar til mere vægt
        </p>
      )}

      <div className="overflow-hidden rounded-card bg-surface">
        <div aria-hidden="true" className={`grid ${gridOf(exercise.kind)} gap-x-2 px-3 pt-2.5 pb-1 text-footnote text-ink-2`}>
          <span className="text-center">Sæt</span>
          <span>Sidst</span>
          {fields.map((f) => (
            <span key={f} className="text-center">
              {COLUMN[f]}
            </span>
          ))}
          {exercise.kind === 'time' && <span className="text-center">Ur</span>}
        </div>
        <ul aria-label={`Sæt, ${label}`}>
          {rounds.map((round) => {
            const row = round.rows.length > 1 ? { ...round.rows[0], side: null } : round.rows[0];
            const write = (patch: Parameters<typeof upsertSet>[1]) => {
              for (const r of round.rows) void upsertSet(key(r.side, r.setNo), patch);
            };
            return (
              <SetRow
                key={`${exercise.id}-${perSide ? 'side' : 'runde'}-${row.side}-${row.setNo}`}
                row={{ ...row, optional: round.optional }}
                kind={exercise.kind}
                log={roundLog(round)}
                ghost={ghostFor(last, round.rows[0].side, round.setNo)}
                previous={previousSet(last, round.rows.map((r) => r.side), round.setNo, exercise.kind)}
                next={round === nextRound}
                record={!!record && record.set_no === round.setNo && round.rows.some((r) => r.side === record.side)}
                onPatch={write}
                onDone={(done, values) => {
                  write({ ...values, done });
                  if (!done) return;
                  // Pr. side: ingen pause mellem siderne i samme sæt. Runder: pause efter hver runde.
                  const rest = perSide || !exercise.perSide ? restAfter(rows, rows.indexOf(round.rows[0]), dose, { supersetFirst }) : supersetFirst ? 0 : dose.restSec;
                  if (rest > 0) startTimer(rest, label, workoutUuid);
                }}
              />
            );
          })}
        </ul>

        <div className="flex flex-wrap items-center gap-1.5 px-3 pt-1.5 pb-3">
          <div role="group" aria-label={`Antal sæt, ${label}`} className="flex items-center rounded-full bg-fill">
            <button type="button" disabled={!canRemoveSet} onClick={() => void removeSet()} aria-label={`Fjern sæt${lastRow ? ` ${lastRow.setNo}` : ''}, ${label}`} className={stepButton}>
              <Minus size={16} weight="bold" aria-hidden="true" />
            </button>
            <span aria-hidden="true" className="text-secondary font-semibold">
              Sæt
            </span>
            <button type="button" onClick={() => void addSet()} aria-label="Tilføj sæt" className={stepButton}>
              <Plus size={16} weight="bold" aria-hidden="true" />
            </button>
          </div>
          <Chip pressed={open === 'note'} onClick={() => setOpen((o) => (o === 'note' ? null : 'note'))}>
            {note?.note ? 'Note ✓' : 'Note'}
          </Chip>
          <Chip pressed={open === 'rpe'} onClick={() => setOpen((o) => (o === 'rpe' ? null : 'rpe'))}>
            RPE{note?.rpe != null && ` ${formatDecimal(note.rpe)}`}
          </Chip>
          <button type="button" onClick={() => setMenu(true)} aria-label={`Mere for ${label}`} className={`${stepButton} ml-auto bg-fill`}>
            <DotsThree size={24} weight="bold" aria-hidden="true" />
          </button>
        </div>
        {open === 'note' && (
          <div className="px-3 pb-3">
            <NoteField label="Note til øvelsen" value={note?.note ?? null} onSave={(v) => void upsertExerciseNote(workoutUuid, exercise.id, { note: v })} />
          </div>
        )}
        {open === 'rpe' && (
          <div className="px-3 pb-3">
            <RpePicker
              label="Hvor hård var øvelsen?"
              target={intensity && `Målet er RPE ${intensity}`}
              value={note?.rpe ?? null}
              onChange={(rpe) => {
                void upsertExerciseNote(workoutUuid, exercise.id, { rpe });
                if (rpe != null) setOpen(null);
              }}
            />
          </div>
        )}
      </div>

      <div className="flex items-start gap-3">
        <ExerciseIllustration
          id={exercise.id}
          name={label}
          size="stage"
          details={
            <div className="flex flex-col gap-1 px-1">
              <p className="num text-body">{[meta, `pause ${dose.restSec} s`].filter(Boolean).join(' · ')}</p>
              {(dose.tempo || dose.note) && <p className="text-secondary">{[dose.tempo, dose.note].filter(Boolean).join(' · ')}</p>}
              {cue && <p className="text-secondary text-ink-2">{cue}</p>}
            </div>
          }
        />
        <div className="min-w-0 flex-1 text-secondary">
          <p className="num text-footnote text-ink-2">{[`Pause ${restText(dose.restSec)}`, aside].filter(Boolean).join(' · ')}</p>
          {(dose.tempo || dose.note) && <p>{[dose.tempo, dose.note].filter(Boolean).join(' · ')}</p>}
          {cue && <p>{cue}</p>}
          {last?.note && <p className="text-ink-2">Sidst: “{last.note}”</p>}
          {open !== 'note' && note?.note && <p>Note: “{note.note}”</p>}
        </div>
      </div>

      <Sheet open={menu} onClose={() => setMenu(false)} title={label}>
        {exercise.perSide && (
          <div className="mb-4 rounded-card bg-bg px-4">
            <Switch label="Forskellig vægt eller reps pr. side" checked={perSide} onChange={(on) => setPerSidePref(on)} />
          </div>
        )}
        <InsetList className="mb-2" inset={52}>
          <InsetRow onClick={canCopy ? act(sameAsLast) : undefined} chevron={false} className={canCopy ? '' : 'opacity-40'}>
            <Copy size={22} className="shrink-0 text-ink-2" aria-hidden="true" />
            <span className="flex-1 text-row">Samme som sidst</span>
          </InsetRow>
          {alt && (
            <InsetRow onClick={act(() => setUseAlt((u) => !u))} chevron={false}>
              <Swap size={22} className="shrink-0 text-ink-2" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-row">{useAlt ? `Tilbage til ${resolved.label}` : `Alternativ: ${alt.label ?? altExercise?.name}`}</span>
                {!useAlt && <span className="block text-secondary text-ink-2">{alt.condition}</span>}
              </span>
            </InsetRow>
          )}
          <InsetRow href={historyHref} chevron={false}>
            <ChartLineUp size={22} className="shrink-0 text-ink-2" aria-hidden="true" />
            <span className="flex-1 text-row">Se historik</span>
          </InsetRow>
          {onMoveUp && (
            <InsetRow onClick={act(onMoveUp)} chevron={false}>
              <ArrowUp size={22} className="shrink-0 text-ink-2" aria-hidden="true" />
              <span className="flex-1 text-row">{superset ? 'Flyt supersettet op' : 'Flyt op'}</span>
            </InsetRow>
          )}
          {onMoveDown && (
            <InsetRow onClick={act(onMoveDown)} chevron={false}>
              <ArrowDown size={22} className="shrink-0 text-ink-2" aria-hidden="true" />
              <span className="flex-1 text-row">{superset ? 'Flyt supersettet ned' : 'Flyt ned'}</span>
            </InsetRow>
          )}
          {onRemove && (
            <InsetRow onClick={act(onRemove)} chevron={false}>
              <Trash size={22} className="shrink-0 text-danger" aria-hidden="true" />
              <span className="flex-1 text-row text-danger">Fjern øvelsen fra træningen</span>
            </InsetRow>
          )}
        </InsetList>
      </Sheet>
    </article>
  );
}
