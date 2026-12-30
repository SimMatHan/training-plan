// Kortene på I dag: smerte-trafiklys, form og søvn, seneste træning, nedtælling og datakilder. Kun rigtige data: mangler
// noget, siger kortet hvad der mangler, og hvor det kommer fra.
import { Bed, ClockCounterClockwise, FirstAid, FlagCheckered, Heartbeat, PlugsConnected } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { activityKind, activityName, coverage, DAILY_METRICS, type CorosActivity } from '../../../shared/coros';
import { dayLabel, type MetricSnapshot } from '../../../shared/goals';
import { formatMetric, getMetric } from '../../../shared/metrics';
import { assessPain, morningTrendFor } from '../../../shared/pain';
import { ACTION } from '../../../shared/painRules';
import { daysBetween, type ProgressData } from '../../../shared/progress';
import { connectCoros, logCorosActivity, type CorosState } from '../../data/coros';
import type { WithingsData } from '../../data/withings';
import { formatShort, weekday, WEEKDAYS } from '../../lib/dates';
import { sessionTitle } from '../../lib/sessions';
import { latestTraining, upcomingEvents } from '../../logic/dashboard';
import { formatDecimal } from '../../logic/numbers';
import { formatDuration, formatPace } from '../../logic/pace';
import { SmallButton, textLink } from '../../ui/Button';
import { CoverageStrip, MiniBars, ShareBar, Spark, type MiniPoint } from '../../ui/MiniCharts';
import { ErrorText } from '../../ui/Screen';
import { StatusDot } from '../../ui/StatusLight';
import { ActivityBreakdown } from './ActivityBreakdown';
import { DashCard, Empty, Stat } from './DashCard';

const DAYS = 14;
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
/** "i dag", "i går", "lørdag" (inden for en uge) eller "7. okt.". */
export function dayName(date: string, today: string) {
  const ago = daysBetween(date, today);
  return ago === 0 ? 'i dag' : ago === 1 ? 'i går' : ago > 1 && ago < 7 ? WEEKDAYS[weekday(date)] : formatShort(date);
}
/** "i dag kl. 07.12" */
export function when(ts: string, today: string) {
  const d = new Date(ts);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${dayName(date, today)} kl. ${d.toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' })}`;
}

/** Serien for en metrik de seneste dage. Har samme dag både uret og en manuel værdi, bruges den manuelle. */
function recent(snapshots: MetricSnapshot[], key: string, today: string, days = DAYS): { points: MiniPoint[]; last: MetricSnapshot | null } {
  const byDate = new Map<string, MetricSnapshot>();
  for (const s of snapshots) if (s.metric_key === key && s.date <= today && (s.source === 'manuel' || !byDate.has(s.date))) byDate.set(s.date, s);
  const points = Array.from({ length: days }, (_, i) => addDays(today, i - days + 1)).map((date) => ({ date, value: byDate.get(date)?.value ?? null }));
  const last = points.findLast((p) => p.value != null);
  return { points, last: last ? byDate.get(last.date)! : null };
}

const meta = (s: MetricSnapshot | null): Record<string, number> => {
  try {
    const m: unknown = s?.meta_json ? JSON.parse(s.meta_json) : null;
    return m && typeof m === 'object' ? (Object.fromEntries(Object.entries(m).filter(([, v]) => typeof v === 'number')) as Record<string, number>) : {};
  } catch {
    return {};
  }
};

/** Hvorfor et COROS-kort er tomt, og hvad man kan gøre. */
function CorosEmpty({ what, coros }: { what: string; coros: CorosState }) {
  if (coros.syncing) return <Empty>Henter fra COROS …</Empty>;
  const status = coros.connection?.status;
  return (
    <Empty>
      Ingen {what} de seneste {DAYS} dage.{' '}
      {status === 'aktiv' ? (
        'Den kommer, når uret har synkroniseret med COROS.'
      ) : (
        <Link href="/datakilder" className={textLink}>
          {status === 'udløbet' ? 'Log ind på COROS igen' : 'Forbind COROS'}
        </Link>
      )}
    </Empty>
  );
}

// ─── Smerte ─────────────────────────────────────────────────────────────────

const PAIN_TEXT = { grøn: `Grøn: ${ACTION.grøn.toLowerCase()}`, gul: `Gul: ${ACTION.gul.toLowerCase()}`, rød: `Rød: ${ACTION.rød.toLowerCase()}`, afventer: 'Afventer morgenscoren', ukendt: 'Score under træning mangler' } as const;

export function PainCard({ data }: { data: ProgressData }) {
  const monitors = data.monitors.filter((m) => m.active);
  if (!monitors.length) return null;
  return (
    <DashCard title="Smerte" icon={FirstAid}>
      <div className="space-y-3">
        {monitors.map((m) => {
          const all = assessPain(data.workouts, data.painScores, m);
          const last = all.at(-1);
          const rising = morningTrendFor(data.painScores, m.id, data.today).rising;
          const shown = all.filter((a) => a.date > addDays(data.today, -DAYS)).slice(-10);
          return (
            <div key={m.id} className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-headline">
                  {last && <StatusDot light={last.light} />}
                  {m.label}
                </p>
                {last ? (
                  <p className="num text-footnote text-ink-2">
                    {PAIN_TEXT[last.light]} · {dayName(last.date, data.today)} {last.during ?? '–'}/10
                    {last.morning != null && `, morgenen efter ${last.morning}/10`}
                  </p>
                ) : (
                  <p className="text-footnote text-ink-2">Ingen score endnu. Den gives efter en træning.</p>
                )}
                {rising && <p className="text-footnote font-medium">Morgenscoren er stigende den seneste uge.</p>}
              </div>
              {shown.length > 1 && (
                <div role="img" aria-label={`De seneste ${shown.length} træninger: ${shown.map((a) => a.light).join(', ')}`} className="flex shrink-0 gap-1">
                  {shown.map((a) => (
                    <span key={a.workoutUuid} title={`${formatShort(a.date)}: ${a.light}`} className="grid">
                      <StatusDot light={a.light} />
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </DashCard>
  );
}

// ─── Form (readiness) ───────────────────────────────────────────────────────

function Reading({ label, metricKey, data, note, color, band }: { label: string; metricKey: string; data: ProgressData; note: (s: MetricSnapshot, points: MiniPoint[]) => string; color: string; band?: boolean }) {
  const { points, last } = recent(data.snapshots, metricKey, data.today);
  const m = meta(last);
  return (
    <div className="min-w-0">
      {last ? (
        <>
          <Stat label={label} value={Math.round(last.value)} unit={getMetric(metricKey)?.unit} />
          <Spark points={points} color={color} band={band && m.lav && m.hoej ? { low: m.lav, high: m.hoej } : null} label={`${label} de seneste ${DAYS} dage, senest ${formatMetric(metricKey, last.value)}`} />
          <p className="mt-1 text-footnote text-ink-2">{last.date === data.today ? note(last, points) : `målt ${dayName(last.date, data.today)}`}</p>
        </>
      ) : (
        <>
          <Stat label={label} value={<span className="text-ink-3">–</span>} />
          <p className="mt-1 text-footnote text-ink-2">ingen data</p>
        </>
      )}
    </div>
  );
}

export function ReadinessCard({ data, coros }: { data: ProgressData; coros: CorosState }) {
  const any = ['hrv_nat', 'hvilepuls', 'restitution_pct'].some((k) => recent(data.snapshots, k, data.today).last);
  return (
    <DashCard title="Form" icon={Heartbeat} note={any ? `${DAYS} dage` : undefined}>
      {any ? (
        <div className="grid grid-cols-3 gap-4">
          <Reading
            label="HRV"
            metricKey="hrv_nat"
            data={data}
            color="var(--cat-back)"
            band
            note={(s) => {
              const m = meta(s);
              return !m.lav || !m.hoej ? 'i nat' : s.value < m.lav ? `under ${m.lav}–${m.hoej}` : s.value > m.hoej ? `over ${m.lav}–${m.hoej}` : `normal ${m.lav}–${m.hoej}`;
            }}
          />
          <Reading
            label="Hvilepuls"
            metricKey="hvilepuls"
            data={data}
            color="var(--brand-red)"
            note={(s, points) => {
              const before = points.slice(0, -1).flatMap((p) => (p.value == null ? [] : [p.value]));
              if (before.length < 5) return 'i dag';
              const diff = Math.round(s.value - before.reduce((a, b) => a + b, 0) / before.length);
              return diff === 0 ? 'som dit snit' : `${Math.abs(diff)} ${diff > 0 ? 'over' : 'under'} snit`;
            }}
          />
          <Reading label="Restitution" metricKey="restitution_pct" data={data} color="var(--cat-mobility)" note={() => 'fra COROS'} />
        </div>
      ) : (
        <CorosEmpty what="HRV, hvilepuls eller restitution" coros={coros} />
      )}
    </DashCard>
  );
}

// ─── Søvn ───────────────────────────────────────────────────────────────────

const STAGES = [
  ['dyb', 'Dyb', 1],
  ['rem', 'REM', 0.65],
  ['let', 'Let', 0.35],
] as const;

export function SleepCard({ data, coros }: { data: ProgressData; coros: CorosState }) {
  const { points, last } = recent(data.snapshots, 'soevn_min', data.today);
  const score = last && data.snapshots.find((s) => s.metric_key === 'soevn_score' && s.date === last.date);
  const m = meta(last);
  const stages = STAGES.filter(([k]) => m[k] != null);
  // Nattens søvn mod de øvrige nætter i perioden, når der er nok at sammenligne med.
  const others = points.filter((p) => p.value != null && p.date !== last?.date).map((p) => p.value!);
  const diff = last && others.length >= 5 ? Math.round(last.value - others.reduce((a, b) => a + b, 0) / others.length) : null;
  const versus = diff == null ? null : Math.abs(diff) < 5 ? 'Som dit snit' : `${formatMetric('soevn_min', Math.abs(diff))} ${diff > 0 ? 'over' : 'under'} dit snit`;
  return (
    <DashCard title="Søvn" icon={Bed} note={last ? (last.date === data.today ? 'i nat' : dayName(last.date, data.today)) : undefined}>
      {last ? (
        <>
          <div className="flex items-end gap-5">
            <Stat value={formatMetric('soevn_min', last.value)} />
            {score && <Stat value={Math.round(score.value)} unit="i score" />}
          </div>
          {versus && <p className="num text-footnote text-ink-2">{versus}</p>}
          {stages.length > 0 && (
            <div className="mt-3">
              <ShareBar
                label={stages.map(([k, name]) => `${name} ${m[k]} %`).join(', ')}
                parts={[...stages.map(([k, , opacity]) => ({ key: k, share: m[k], color: 'var(--cat-calf)', opacity })), ...(m.vaagen ? [{ key: 'vaagen', share: m.vaagen, color: 'var(--ink-3)' }] : [])]}
              />
              <ul className="num mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-footnote text-ink-2">
                {stages.map(([k, name, opacity]) => (
                  <li key={k} className="flex items-center gap-1.5">
                    <span aria-hidden="true" className="size-2 rounded-full" style={{ background: 'var(--cat-calf)', opacity }} />
                    {name} {m[k]} %
                  </li>
                ))}
                {m.vaagen != null && (
                  <li className="flex items-center gap-1.5">
                    <span aria-hidden="true" className="size-2 rounded-full bg-ink-3" />
                    Vågen {m.vaagen} %
                  </li>
                )}
              </ul>
            </div>
          )}
          <div className="mt-3">
            <MiniBars points={points} color="var(--cat-calf)" format={(v) => formatMetric('soevn_min', v)} label={`Søvn pr. nat de seneste ${DAYS} nætter; ${points.filter((p) => p.value != null).length} med data`} />
            <p className="mt-1 text-footnote text-ink-2">De seneste {DAYS} nætter</p>
          </div>
        </>
      ) : (
        <CorosEmpty what="søvn" coros={coros} />
      )}
    </DashCard>
  );
}

// ─── Seneste træning ────────────────────────────────────────────────────────

const TYPE_NAME = { løb: 'Løb', styrke: 'Styrke', cardio: 'Cardio', mobilitet: 'Mobilitet' } as const;

export function LatestCard({ data, coros, thresholdHr, slug, className }: { data: ProgressData; coros: CorosState; thresholdHr: number | null; slug: string; className?: string }) {
  const latest = latestTraining(data.workouts, coros.activities ?? []);
  if (!latest)
    return (
      <DashCard className={className} title="Seneste træning" icon={ClockCounterClockwise}>
        <Empty>Ingen træning logget endnu.</Empty>
      </DashCard>
    );
  const { workout: w, activity: a } = latest;
  const session = w?.planned_session_id ? data.plan?.sessions.find((s) => s.id === w.planned_session_id) : undefined;
  const title = session ? sessionTitle(session) : w ? (w.activity ?? TYPE_NAME[w.type]) : activityName(a!);
  // Uret måler; loggen er tastet ind. Findes begge, vises urets tal.
  const km = a?.distanceM ? a.distanceM / 1000 : (w?.distance_km ?? null);
  const sec = a?.durationSec ?? w?.duration_sec ?? null;
  const run = w ? w.type === 'løb' : activityKind(a!.sportType) === 'løb';
  const sets = w?.type === 'styrke' ? data.sets.filter((s) => s.workout_uuid === w.uuid && s.done) : [];
  const stats: [string, string, string?][] = [
    ...(run && km ? [['Distance', formatDecimal(km), 'km'] as [string, string, string]] : []),
    ...(sets.length ? [['Øvelser', String(new Set(sets.map((s) => s.exercise_id)).size)] as [string, string], ['Sæt', String(sets.length)] as [string, string]] : []),
    ...(sec ? [['Tid', formatDuration(sec)] as [string, string]] : []),
    ...(run && km && sec ? [['Tempo', formatPace(sec, km) ?? '–', '/km'] as [string, string, string]] : []),
    ...((a?.avgHr ?? w?.avg_hr) ? [['Puls', String(a?.avgHr ?? w?.avg_hr)] as [string, string]] : []),
    ...(!run && w?.rpe != null ? [['RPE', formatDecimal(w.rpe)] as [string, string]] : []),
  ].slice(0, 4) as [string, string, string?][];
  return (
    <DashCard className={className} title="Seneste træning" icon={ClockCounterClockwise} note={dayName(latest.date, data.today)} href={`/dag/${latest.date}?tilbage=/`}>
      <p className="mb-2 text-headline">{title}</p>
      {stats.length > 0 && (
        <dl className="mb-4 flex flex-wrap gap-x-5 gap-y-2">
          {stats.map(([label, value, unit]) => (
            <div key={label}>
              <dt className="text-footnote text-ink-2">{label}</dt>
              <dd className="num text-headline">
                {value}
                {unit && <span className="ml-0.5 text-footnote font-normal text-ink-2">{unit}</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {a ? (
        <ActivityBreakdown activity={a} thresholdHr={thresholdHr} />
      ) : (
        <p className="text-footnote text-ink-2">
          {coros.connection?.status === 'aktiv' ? 'Ingen måling fra uret passer til denne træning.' : 'Splits, puls og zoner kræver, at COROS er forbundet.'}
        </p>
      )}
      {!w && a && activityKind(a.sportType) === 'løb' && <LogRunButton slug={slug} activity={a} onLogged={coros.reload} />}
    </DashCard>
  );
}

function LogRunButton({ slug, activity, onLogged }: { slug: string; activity: CorosActivity; onLogged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  return (
    <div className="mt-4">
      <p className="mb-2 text-footnote text-ink-2">Løbet er kun på uret. Føj det til loggen, så du kan give smertescore og RPE.</p>
      <SmallButton
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(undefined);
          try {
            await logCorosActivity(slug, activity.id);
            onLogged();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? 'Føjer til …' : 'Føj til loggen'}
      </SmallButton>
      <ErrorText className="mt-2">{error}</ErrorText>
    </div>
  );
}

// ─── Nedtælling ─────────────────────────────────────────────────────────────

export function CountdownCard({ data, className }: { data: ProgressData; className?: string }) {
  const [next, after] = upcomingEvents(data);
  const { plan, today } = data;
  if (!next)
    return (
      <DashCard className={className} title="Næste mål" icon={FlagCheckered} href="/maal">
        <Empty>Intet kommende løb eller mål. Opret et under Mål.</Empty>
      </DashCard>
    );
  // Ugerne i planen frem mod dagen, når dagen ligger i planen.
  const weeks = plan && next.date >= plan.startDate ? plan.weeks.filter((w) => w.startDate <= next.date) : [];
  const inPlan = !!plan && weeks.length > 0 && next.date <= addDays(plan.weeks.at(-1)!.startDate, 6);
  const current = weeks.findLastIndex((w) => w.startDate <= today);
  return (
    <DashCard className={className} title="Næste mål" icon={FlagCheckered} note={dayLabel(next.date)} href={next.href}>
      <div className="flex items-baseline gap-3">
        <p className="num shrink-0">
          <span className="text-large-title">{next.daysLeft}</span> <span className="text-secondary text-ink-2">{next.daysLeft === 1 ? 'dag' : 'dage'}</span>
        </p>
        <div className="min-w-0">
          <p className="text-headline">{next.title}</p>
          {next.from === 'plan' && plan && <p className="text-footnote text-ink-2">{plan.title}</p>}
        </div>
      </div>
      {inPlan && current >= 0 && (
        <div className="mt-3">
          <div role="img" aria-label={`Uge ${current + 1} af ${weeks.length} frem mod dagen`} className="flex gap-0.5">
            {weeks.map((w, i) => (
              <span key={w.weekNo} className={`h-1.5 flex-1 rounded-full ${i < current ? 'bg-ink-2' : i === current ? 'bg-brand-red' : 'bg-fill'}`} />
            ))}
          </div>
          <p className="num mt-1.5 text-footnote text-ink-2">
            Uge {current + 1} af {weeks.length}
          </p>
        </div>
      )}
      {after && (
        <p className="num mt-2 text-footnote text-ink-2">
          Derefter: {after.title}, {dayLabel(after.date, after.date.slice(0, 4) !== today.slice(0, 4))}
        </p>
      )}
    </DashCard>
  );
}

// ─── Datakilder ─────────────────────────────────────────────────────────────

export const METRIC_SHORT: Record<string, string> = { soevn_min: 'Søvn', hrv_nat: 'HRV', hvilepuls: 'Hvilepuls', restitution_pct: 'Restitution', traeningsbelastning_7d: 'Belastning' };

export function CoverageRows({ data, days }: { data: Pick<ProgressData, 'snapshots' | 'today'>; days: number }) {
  return (
    <ul className="space-y-2.5">
      {coverage(data.snapshots, data.today, days, DAILY_METRICS).map((c) => (
        <li key={c.metricKey} className="grid grid-cols-[84px_minmax(0,1fr)_auto] items-center gap-3 text-footnote">
          <span>{METRIC_SHORT[c.metricKey]}</span>
          <CoverageStrip days={c.days} label={`${METRIC_SHORT[c.metricKey]}: data ${c.count} af ${days} dage`} />
          <span className="num min-w-10 text-right text-ink-2">
            {c.count}/{days}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Det, linjen skal vide om en datakilde (COROS eller Withings). */
export interface SourceState {
  connection?: { status: 'ingen' | 'aktiv' | 'udløbet'; lastSuccess: string | null; lastError: string | null; lastAttempt?: string | null };
  loadError?: string;
  offline: boolean;
  syncing: boolean;
}

/** Forbindelsens tilstand i én linje, med prik og tekst. */
export function ConnectionLine({ name = 'COROS', source, today, bare = false }: { name?: string; source: SourceState; today: string; /** Navnet står allerede over linjen. */ bare?: boolean }): ReactNode {
  const c = source.connection;
  const [dot, text] = !c
    ? ['border-2 border-ink-3', source.loadError ?? (source.offline ? 'Ingen forbindelse til serveren' : 'Henter …')]
    : source.syncing
      ? ['bg-status-yellow', `Henter fra ${name} …`]
      : c.status === 'ingen'
        ? ['border-2 border-ink-3', `${name} er ikke forbundet`]
        : c.status === 'udløbet'
          ? ['bg-status-red', `${name}: log ind igen`]
          : c.lastSuccess
            ? [c.lastError ? 'bg-status-yellow' : 'bg-status-green', `${name} hentet ${when(c.lastSuccess, today)}`]
            : [c.lastError ? 'bg-status-red' : 'border-2 border-ink-3', c.lastError ? `${name} kunne ikke hentes` : `${name} er forbundet, intet hentet endnu`];
  const shown = bare && text.startsWith(name) ? text.slice(name.length).replace(/^:? (er )?/, '').replace(/^./, (l) => l.toUpperCase()) : text;
  return (
    <p className="flex items-center gap-2 text-secondary font-medium" aria-live="polite">
      <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${dot}`} />
      {shown}
    </p>
  );
}

export function SourcesCard({ data, coros, withings, slug, className }: { data: ProgressData; coros: CorosState; withings: WithingsData; slug: string; className?: string }) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const status = coros.connection?.status;
  const hasAny = data.snapshots.some((s) => s.source === 'coros');
  // Hvad der mangler, i ord; alle dagene står på Datakilder.
  const gaps = coverage(data.snapshots, data.today, DAYS, DAILY_METRICS).flatMap((c) => (c.count < DAYS ? [`${METRIC_SHORT[c.metricKey]} ${DAYS - c.count}`] : []));
  return (
    <DashCard className={className} title="Datakilder" icon={PlugsConnected} href="/datakilder">
      <ConnectionLine source={coros} today={data.today} />
      {coros.connection?.lastError && status === 'aktiv' && <p className="mt-1 text-footnote text-ink-2">{coros.connection.lastError}</p>}
      {(status === 'ingen' || status === 'udløbet') && (
        <SmallButton
          variant="primary"
          className="mt-3"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(undefined);
            try {
              await connectCoros(slug);
            } catch (e) {
              setError((e as Error).message);
              setBusy(false);
            }
          }}
        >
          {status === 'ingen' ? 'Forbind COROS' : 'Log ind på COROS'}
        </SmallButton>
      )}
      <ErrorText className="mt-2">{error}</ErrorText>
      {withings.connection && withings.connection.status !== 'ingen' && (
        <div className="mt-2">
          <ConnectionLine name="Withings" source={withings} today={data.today} />
        </div>
      )}
      {hasAny && <p className="num mt-3 text-footnote text-ink-2">{gaps.length ? `Dage uden data de seneste ${DAYS}: ${gaps.join(', ')}` : `Ingen huller de seneste ${DAYS} dage`}</p>}
    </DashCard>
  );
}
