import { useState } from 'react';
import type { CorosActivity } from '../../shared/coros';
import type { RunSession, ScheduledSession } from '../../shared/plan.schema';
import type { Workout } from '../../shared/records.schema';
import { formatRange } from '../../shared/resolve';
import { useThresholdHr, useWatchRun } from '../data/coros';
import { usePlan } from '../data/plan';
import { patchWorkout } from '../data/workouts';
import { formatDecimal } from '../logic/numbers';
import { formatDuration, formatPace, joinDuration, splitDuration } from '../logic/pace';
import { SmallButton, TextButton } from '../ui/Button';
import { Card } from '../ui/InsetList';
import { ErrorText } from '../ui/Screen';
import { ActivityBreakdown } from './dashboard/ActivityBreakdown';
import { NumberField } from './NumberField';

/** "5,25 km · 29:24 · 5:36 /km · puls 140" */
export const watchLine = (a: CorosActivity) => {
  const km = a.distanceM ? a.distanceM / 1000 : null;
  const pace = formatPace(a.durationSec, km);
  return [km && `${formatDecimal(Math.round(km * 100) / 100)} km`, a.durationSec && formatDuration(a.durationSec), pace && `${pace} /km`, a.avgHr && `puls ${a.avgHr}`].filter(Boolean).join(' · ');
};

/** Planens løb: hovedsæt, pause, fart og formål. */
export function RunPlan({ session, scheduled }: { session: RunSession; scheduled?: ScheduledSession }) {
  const plan = [
    ['Hovedsæt', session.mainSet],
    ['Pause', session.rest],
    ['Målfart', session.targetPace],
    ['Mål', scheduled?.targetKm ? formatRange(scheduled.targetKm, ' km') : scheduled?.targetMin ? formatRange(scheduled.targetMin, ' min') : undefined],
    ['Opvarmning', session.warmup],
    ['Formål', session.purpose],
  ].filter((r): r is [string, string] => !!r[1]);
  return (
    <>
      {scheduled?.condition && <p className="mb-3 rounded-card bg-surface px-4 py-3 text-headline">{scheduled.condition}</p>}
      {plan.length > 0 && (
        <dl className="mb-6 grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-2 rounded-card bg-surface p-4 text-secondary">
          {plan.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-ink-2">{k}</dt>
              <dd className="num">{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}

/**
 * Log af løb, cardio og aktiviteter uden for planen (padel o.l.). Et løb udfyldes fra COROS (useWatchRun) og vises med
 * splits og puls; felterne bruges, når uret ikke har løbet, eller når tallene skal rettes.
 */
export function RunLog({ workout, session, scheduled }: { workout: Workout; session?: RunSession; scheduled?: ScheduledSession }) {
  const { min, sec } = splitDuration(workout.duration_sec);
  const pace = formatPace(workout.duration_sec, workout.distance_km);
  // Distance er kun påkrævet for løb.
  const cardio = workout.type !== 'løb';
  const save = (patch: Partial<Workout>) => void patchWorkout(workout.uuid, patch);
  const watch = useWatchRun(usePlan().slug, workout);
  const thresholdHr = useThresholdHr();
  const [editing, setEditing] = useState(false);

  return (
    <section className="mb-10">
      {session && <RunPlan session={session} scheduled={scheduled} />}

      {watch.used && !editing ? (
        <WatchRun activity={watch.used} thresholdHr={thresholdHr} onEdit={() => setEditing(true)} />
      ) : (
        <>
          {!cardio && <WatchNotice watch={watch} open={!workout.finished_at} onUsed={() => setEditing(false)} />}
          <div className="grid grid-cols-2 gap-3">
            <label className="col-span-2 flex flex-col gap-1 text-footnote text-ink-2">
              Distance (km){cardio && ' — valgfri'}
              <NumberField decimal label="Distance i km" value={workout.distance_km} placeholder={scheduled?.targetKm ? formatRange(scheduled.targetKm) : ''} onValue={(v) => save({ distance_km: v })} />
            </label>
            <label className="flex flex-col gap-1 text-footnote text-ink-2">
              Tid, min
              <NumberField label="Tid, minutter" value={min} placeholder={scheduled?.targetMin ? formatRange(scheduled.targetMin) : ''} onValue={(v) => save({ duration_sec: joinDuration(v, sec) })} />
            </label>
            <label className="flex flex-col gap-1 text-footnote text-ink-2">
              sek
              <NumberField label="Tid, sekunder" value={sec} onValue={(v) => save({ duration_sec: joinDuration(min, v == null ? null : Math.min(v, 59)) })} />
            </label>
            <label className="flex flex-col gap-1 text-footnote text-ink-2">
              Gns. puls
              <NumberField label="Gennemsnitspuls" value={workout.avg_hr} onValue={(v) => save({ avg_hr: v != null && v >= 30 && v <= 250 ? v : null })} />
            </label>
            <div className="flex flex-col gap-1 text-footnote text-ink-2">
              Tempo
              <output className="num flex h-14 items-center justify-center rounded-[10px] bg-surface text-title text-ink" aria-label="Tempo, minutter pr. km">
                {pace ? `${pace}` : '–'}
                {pace && <span className="ml-1 text-secondary font-normal text-ink-2">/km</span>}
              </output>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/** Løbet, som uret målte det: tallene, splits, puls og zoner. */
function WatchRun({ activity: a, thresholdHr, onEdit }: { activity: CorosActivity; thresholdHr: number | null; onEdit: () => void }) {
  const km = a.distanceM! / 1000;
  return (
    <Card>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-headline">Fra uret</h2>
        <TextButton onClick={onEdit} className="-my-2 -mr-2">
          Ret tallene
        </TextButton>
      </div>
      <dl className="mb-4 grid grid-cols-4 gap-2">
        {[
          ['Distance', `${formatDecimal(Math.round(km * 100) / 100)} km`],
          ['Tid', formatDuration(a.durationSec!)],
          ['Tempo', formatPace(a.durationSec, km) ?? '–'],
          ['Puls', a.avgHr ? String(a.avgHr) : '–'],
        ].map(([k, v]) => (
          <div key={k}>
            <dt className="text-footnote text-ink-2">{k}</dt>
            <dd className="num text-headline">{v}</dd>
          </div>
        ))}
      </dl>
      <ActivityBreakdown activity={a} thresholdHr={thresholdHr} table />
    </Card>
  );
}

/** Over felterne: løb fra uret, der kan bruges, eller hvorfor der ikke er noget. Intet uden en forbindelse til COROS. */
function WatchNotice({ watch, open, onUsed }: { watch: ReturnType<typeof useWatchRun>; open: boolean; onUsed: () => void }) {
  if (watch.runs.length > 0)
    return (
      <Card className="mb-4 space-y-3">
        <h2 className="text-headline">{watch.runs.length === 1 ? 'Løbet fra uret' : 'Vælg løbet fra uret'}</h2>
        {watch.runs.map((a) => (
          <div key={a.id} className="flex items-center justify-between gap-3">
            <p className="num text-secondary text-ink-2">{watchLine(a)}</p>
            <SmallButton
              className="shrink-0"
              aria-label={`Brug urets tal: ${watchLine(a)}`}
              onClick={() => {
                void watch.use(a);
                onUsed();
              }}
            >
              Brug
            </SmallButton>
          </div>
        ))}
      </Card>
    );
  if (!open || watch.connection?.status !== 'aktiv') return null;
  return (
    <Card className="mb-4">
      <p className="mb-3 text-secondary text-ink-2" aria-live="polite">
        {watch.syncing ? 'Henter løbet fra COROS …' : 'COROS har intet løb den dag endnu. Synkronisér uret i COROS-appen, og hent igen, eller skriv tallene selv.'}
      </p>
      <SmallButton onClick={() => void watch.sync()} disabled={watch.syncing}>
        {watch.syncing ? 'Henter …' : 'Hent fra uret'}
      </SmallButton>
      <ErrorText className="mt-2">{watch.syncing ? undefined : watch.error}</ErrorText>
    </Card>
  );
}
