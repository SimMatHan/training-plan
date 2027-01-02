import { useEffect, useState, type CSSProperties } from 'react';
import { MeAvatar } from '../ui/Avatar';
import { Link, useLocation, useSearch } from 'wouter';
import type { Plan } from '../../shared/plan.schema';
import { getSession, weekForDate } from '../../shared/resolve';
import type { ExerciseHistoryEntry, WeeklySummary } from '../../shared/history';
import { AthletePicker, useViewedAthlete } from '../components/AthletePicker';
import { ProgressOverview } from '../components/ProgressOverview';
import { useAllExerciseHistories, useExerciseOverview, useWeeklySummaries, type ExerciseOverview } from '../data/history';
import { usePlan, type ActivePlan } from '../data/plan';
import { useRemote, useRemoteHistories } from '../data/remote';
import { athleteApi } from '../lib/api';
import { useWide } from '../lib/media';
import { ExerciseHistoryView } from './ExerciseHistoryPage';
import { ReadOnlyNote } from './ProposalPage';
import { formatShort, todayIso, weekday, WEEKDAYS_SHORT } from '../lib/dates';
import { sessionTitle } from '../lib/sessions';
import { dayState } from '../logic/progress';
import { formatDecimal } from '../logic/numbers';
import { lastResult } from '../components/TodayCard';
import { formatDuration } from '../logic/pace';
import { exerciseCategory } from '../logic/category';
import { TILE_INSET, ExerciseRow } from '../ui/ExerciseRow';
import { Card, InsetList } from '../ui/InsetList';
import { ErrorText, Muted, Screen } from '../ui/Screen';
import { Segmented } from '../ui/Segmented';
import { StatusDot, StatusLight } from '../ui/StatusLight';
import { CaretDown, Check } from '@phosphor-icons/react';
import { PlanStatus } from './PlanStatus';

type Tab = 'oevelser' | 'fremgang' | 'uger';

const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
const TAB_KEY = 'traeningsnav.historyTab';

function readTab(): Tab {
  try {
    const t = localStorage.getItem(TAB_KEY);
    return t === 'uger' || t === 'fremgang' ? t : 'oevelser';
  } catch {
    return 'oevelser';
  }
}

export function HistoryPage() {
  const { active } = usePlan();
  const viewed = useViewedAthlete(new URLSearchParams(useSearch()).get('atlet'));
  const [tab, setTab] = useState<Tab>(readTab);
  if (viewed.own && !active) return <PlanStatus title="Historik" picker />;

  const choose = (t: Tab) => {
    setTab(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      // Ikke kritisk.
    }
  };

  return (
    <Screen wide title="Historik" accessory={<MeAvatar />}>
      <AthletePicker value={viewed.slug} />
      {!viewed.own && <ReadOnlyNote name={viewed.name} />}
      <Segmented
        className="mb-6 lg:max-w-md"
        label="Vis historik pr."
        value={tab}
        onChange={choose}
        options={[
          { value: 'oevelser', label: 'Øvelser' },
          { value: 'fremgang', label: 'Fremgang' },
          { value: 'uger', label: 'Uger' },
        ]}
      />
      {viewed.own ? (
        tab === 'oevelser' ? (
          <OwnExercises />
        ) : tab === 'fremgang' ? (
          <OwnProgress />
        ) : (
          <WeekList />
        )
      ) : (
        <CoachHistory slug={viewed.slug} tab={tab} />
      )}
    </Screen>
  );
}

function OwnExercises() {
  const { active } = usePlan();
  const overview = useExerciseOverview();
  if (!overview || !active) return <Muted>Henter …</Muted>;
  return <ExerciseList overview={overview} plan={active.plan} />;
}

function OwnProgress() {
  const { active } = usePlan();
  const histories = useAllExerciseHistories();
  if (!histories || !active) return <Muted>Henter …</Muted>;
  return <ProgressOverview histories={histories} plan={active.plan} />;
}

/**
 * Øvelser med historik. `query` sendes med til detaljesiden (trænervisning: ?atlet=<slug>).
 * Brede skærme: et tryk viser øvelsen ved siden af listen. Valget står i adressen (?oevelse=), så det overlever
 * et kig i en træning og tilbage.
 */
function ExerciseList({ overview, plan, query = '' }: { overview: ExerciseOverview[]; plan: Plan | undefined; query?: string }) {
  const wide = useWide();
  const [, navigate] = useLocation();
  const params = new URLSearchParams(useSearch());
  if (overview.length === 0) return <Muted>Ingen øvelser logget endnu.</Muted>;

  const wanted = params.get('oevelse');
  const selected = overview.some((o) => o.exerciseId === wanted) ? wanted! : overview[0].exerciseId;
  const select = (id: string) => {
    params.set('oevelse', id);
    navigate(`/historik?${params}`, { replace: true });
  };

  const list = (
    <InsetList inset={TILE_INSET}>
      {overview.map((o) => {
        const ex = plan?.exercises.find((e) => e.id === o.exerciseId);
        const r = lastResult(o.last, ex?.kind);
        return (
          <ExerciseRow
            key={o.exerciseId}
            category={exerciseCategory(plan, o.exerciseId)}
            name={ex?.name ?? o.exerciseId}
            detail={`${o.times} ${o.times === 1 ? 'gang' : 'gange'} · sidst ${formatShort(o.last.date)}`}
            value={r ? `${r.value} ${r.unit}` : undefined}
            sub={r?.sub}
            {...(wide ? { onClick: () => select(o.exerciseId), current: o.exerciseId === selected } : { href: `/historik/oevelse/${o.exerciseId}${query}` })}
          />
        );
      })}
    </InsetList>
  );
  if (!wide) return list;
  return (
    <div className="grid grid-cols-[minmax(0,5fr)_minmax(0,6fr)] items-start gap-8">
      {list}
      {/* Følger med, mens listen rulles; er den højere end vinduet, ruller den selv. */}
      <section aria-label="Valgt øvelse" className="sticky top-16 -mx-1 max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain px-1">
        <ExerciseHistoryView key={selected} exerciseId={selected} panel />
      </section>
    </div>
  );
}

function WeekList() {
  const { active } = usePlan();
  const plan = active?.plan;
  const today = todayIso();
  const current = plan ? (weekForDate(plan, today)?.weekNo ?? (today < plan.startDate ? 0 : plan.weeks.length)) : 0;
  const summaries = useWeeklySummaries(plan, current);
  if (!summaries) return <Muted>Henter …</Muted>;
  if (summaries.length === 0) return <Muted>Planen er ikke startet endnu.</Muted>;
  return (
    <ul className="flex flex-col gap-3 xl:grid xl:grid-cols-2 xl:items-start">
      {summaries.map((w) => (
        <WeekCard key={w.weekNo} week={w} isCurrent={w.weekNo === current} plan={plan!} />
      ))}
    </ul>
  );
}

/** Trænervisning: en anden atlets historik, hentet fra serveren og skrivebeskyttet. */
function CoachHistory({ slug, tab }: { slug: string; tab: Tab }) {
  const plan = useRemote<ActivePlan | null>(slug, '/plan/active');
  const overview = useRemote<ExerciseOverview[]>(slug, tab === 'uger' ? null : '/history/exercises');
  // Fremgang kræver mindst to gange pr. øvelse; kun de øvelser hentes.
  const histories = useRemoteHistories<ExerciseHistoryEntry>(slug, tab === 'fremgang' && overview.data ? overview.data.filter((o) => o.times >= 2).map((o) => o.exerciseId) : null);
  const [weeks, setWeeks] = useState<WeeklySummary[]>();
  const p = plan.data?.plan;
  const today = todayIso();
  const current = p ? (weekForDate(p, today)?.weekNo ?? (today < p.startDate ? 0 : p.weeks.length)) : 0;
  useEffect(() => {
    if (tab !== 'uger' || !p) return;
    let cancelled = false;
    const nos = p.weeks.filter((w) => w.weekNo <= current).map((w) => w.weekNo);
    Promise.all(nos.map((n) => athleteApi<WeeklySummary>(slug, `/history/weeks/${n}`))).then(
      (list) => !cancelled && setWeeks(list.reverse()),
      () => !cancelled && setWeeks([]),
    );
    return () => {
      cancelled = true;
    };
  }, [slug, tab, p, current]);

  if (plan.error || overview.error) return <ErrorText>{plan.error ?? overview.error}</ErrorText>;
  if (plan.loading) return <Muted>Henter …</Muted>;
  if (tab === 'oevelser') return overview.data ? <ExerciseList overview={overview.data} plan={p} query={`?atlet=${slug}`} /> : <Muted>Henter …</Muted>;
  if (tab === 'fremgang') {
    if (histories.error) return <ErrorText>{histories.error}</ErrorText>;
    return histories.data ? <ProgressOverview histories={histories.data} plan={p} query={`?atlet=${slug}`} /> : <Muted>Henter …</Muted>;
  }
  if (!p) return <Muted>Ingen plan endnu.</Muted>;
  if (!weeks) return <Muted>Henter …</Muted>;
  if (weeks.length === 0) return <Muted>Planen er ikke startet endnu.</Muted>;
  return (
    <ul className="flex flex-col gap-3 xl:grid xl:grid-cols-2 xl:items-start">
      {weeks.map((w) => (
        <WeekCard key={w.weekNo} week={w} isCurrent={w.weekNo === current} plan={p} readOnly />
      ))}
    </ul>
  );
}

/** Separatorerne i ugekortet starter ved navnet, efter ugedagen (w-9 + gap-3). */
const ROW_INSET = { '--sep-inset': '48px' } as CSSProperties;

/** Én uges opsummering. `readOnly` (trænervisning): ingen links til atletens træninger, som kun findes på hendes telefon. */
export function WeekCard({ week, isCurrent, plan, readOnly = false }: { week: WeeklySummary; isCurrent: boolean; plan: Plan; readOnly?: boolean }) {
  const [open, setOpen] = useState(isCurrent);
  const title = (id: string, fallback: string) => {
    const s = getSession(plan, id);
    return s ? sessionTitle(s) : fallback;
  };
  const link = (href: string, text: string) =>
    readOnly ? (
      text
    ) : (
      <Link href={href} className="relative underline decoration-separator underline-offset-4 before:absolute before:-inset-x-2 before:-inset-y-3">
        {text}
      </Link>
    );
  return (
    // Den aktuelle uge er foldet ud og fylder hele bredden, så der ikke bliver hul ved siden af den.
    <li className={isCurrent ? 'xl:col-span-2' : ''}>
      <Card flush>
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-16 w-full items-center gap-3 rounded-card px-4 py-3 text-left transition-colors duration-150 hover:bg-hover">
          <span className="min-w-0 flex-1">
            <span className="block text-headline">
              Uge {week.weekNo}
              <span className="font-normal text-ink-2">
                {' '}
                · {formatShort(week.startDate)}–{formatShort(week.endDate)}
              </span>
            </span>
            <span className="num block text-secondary text-ink-2">
              {week.done}/{week.planned} sessioner{week.skipped > 0 && ` · ${week.skipped} sprunget over`}
              {week.runKm > 0 && ` · ${formatDecimal(week.runKm)} km løb`}
              {week.mobilityDays > 0 && ` · mobilitet ${week.mobilityDays} ${week.mobilityDays === 1 ? 'dag' : 'dage'}`}
            </span>
          </span>
          {week.lights.length > 0 && (
            <span className="flex gap-1" aria-label={`Trafiklys: ${week.lights.join(', ')}`}>
              {week.lights.map((l, i) => (
                <StatusDot key={i} light={l} />
              ))}
            </span>
          )}
          <CaretDown size={16} weight="bold" className={`shrink-0 text-ink-3 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        {open && (
          <div className="border-t-[0.5px] border-separator px-4 pt-1 pb-3">
            <ul className="inset-list" style={ROW_INSET}>
              {week.sessions.map((s) => (
                <li key={`${s.sessionId}-${s.plannedDay}`} className="flex items-start gap-3 py-2.5">
                  <span className="w-9 shrink-0 text-secondary text-ink-2">
                    {link(`/dag/${addDays(week.startDate, s.day - 1)}?tilbage=/historik`, WEEKDAYS_SHORT[s.day])}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-body">
                      {s.workoutUuid ? link(`/session/${s.workoutUuid}`, title(s.sessionId, s.name)) : title(s.sessionId, s.name)}
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-footnote text-ink-2">
                      <span className={`inline-flex items-center gap-1 ${s.status === 'lavet' ? 'font-medium text-ink' : ''}`}>
                        {s.status === 'lavet' && <Check size={13} weight="bold" className="text-status-green" aria-hidden="true" />}
                        {s.status === 'lavet'
                          ? 'Lavet'
                          : s.status === 'sprunget-over'
                            ? `Sprunget over${s.skipReason ? ` · ${s.skipReason}` : ''}`
                            : s.status === 'i-gang'
                              ? 'I gang'
                              : !s.optional && dayState(addDays(week.startDate, s.day - 1), todayIso()) === 'past'
                                ? 'Misset'
                                : 'Ikke lavet'}
                      </span>
                      {s.light && <StatusLight small light={s.light} />}
                      {s.optional && <span>Valgfri</span>}
                      {s.day !== s.plannedDay && <span>Flyttet fra {WEEKDAYS_SHORT[s.plannedDay]}</span>}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {week.extras.length > 0 && (
              <>
                <h3 className="mt-4 mb-1 text-footnote font-semibold text-ink-2">Andre aktiviteter</h3>
                <ul className="inset-list" style={ROW_INSET}>
                  {week.extras.map((x) => (
                    <li key={x.workoutUuid} className="flex items-start gap-3 py-2.5">
                      <span className="w-9 shrink-0 text-secondary text-ink-2">{WEEKDAYS_SHORT[weekday(x.date)]}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-body">{link(`/session/${x.workoutUuid}`, x.name)}</span>
                        {(x.durationSec != null || x.light) && (
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-footnote text-ink-2">
                            {x.durationSec != null && <span className="num">{formatDuration(x.durationSec)}</span>}
                            {x.light && <StatusLight small light={x.light} />}
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {week.volume.length > 0 && (
              <>
                <h3 className="mt-4 mb-1 text-footnote font-semibold text-ink-2">Volumen pr. øvelse</h3>
                <table className="num w-full text-footnote">
                  <tbody>
                    {week.volume.map((v) => (
                      <tr key={v.exerciseId}>
                        <td className="py-0.5 pr-2">{v.name}</td>
                        <td className="py-0.5 text-right whitespace-nowrap text-ink-2">
                          {v.sets} sæt{v.reps > 0 && ` · ${v.reps} reps`}
                        </td>
                        {week.volume.some((x) => x.volumeKg > 0) && <td className="py-0.5 pl-3 text-right whitespace-nowrap">{v.volumeKg > 0 ? `${formatDecimal(v.volumeKg)} kg` : ''}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        )}
      </Card>
    </li>
  );
}
