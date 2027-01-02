// Fanen Mål: oversigt (næste A-mål, resten efter prioritet, afsluttede), tidslinje, grafer og detalje.
// Siden svarer på tre spørgsmål i rækkefølge: hvor skal jeg hen (næste A-mål), hvor er jeg (km, styrke og vægt, også uden mål),
// og hvad fører derhen (grafer, alle mål, tidslinje). Desktop: tidslinje og detalje side om side. Mobil: karrusel med de øvrige minigrafer.
// Smerte står altid øverst: en gul eller rød monitor går forud for al fremdrift.
import { CalendarDots, Plus } from '@phosphor-icons/react';
import { useState } from 'react';
import { Link, useLocation, useRoute, useSearch } from 'wouter';
import { dayLabel } from '../../shared/goals';
import type { GoalSummary, ProgressData } from '../../shared/progress';
import { AthletePicker, useViewedAthlete } from '../components/AthletePicker';
import { CorosAgeLine, GoalProposalBanner, PainFirst, SavedAtLine, sourceText, StateLabel } from '../components/GoalBits';
import { CHARTS, chartsFor, ChartById, ChartCard, chartTitle, GoalMetricChart, hasData, type ChartId } from '../components/GoalCharts';
import { GoalDetailView } from '../components/GoalDetailView';
import { TimelineGrid, TimelineList, timelineRange } from '../components/GoalTimeline';
import { MilestoneSheet } from '../components/MilestoneSheet';
import { GoalHero, Road } from '../components/goals/GoalHero';
import { ProgressionCards } from '../components/Progression';
import { useCharts, useGoalDetail, useGoalMilestones, useGoalOverview, useMetricSeries, useTimeline } from '../data/goals';
import { todayIso } from '../lib/dates';
import { useDesktop } from '../lib/media';
import { trendTitle } from '../logic/conclusion';
import { MeAvatar } from '../ui/Avatar';
import { ButtonLink, SmallButton, textLink } from '../ui/Button';
import { Card, Group, InsetList, InsetRow, RowText } from '../ui/InsetList';
import { Muted, Screen } from '../ui/Screen';
import { ReadOnlyNote } from './ProposalPage';

/** Atleten der vises: ?atlet=<slug> eller den valgte; kun ejeren kan rette. */
export function useGoalAthlete() {
  const viewed = useViewedAthlete(new URLSearchParams(useSearch()).get('atlet'));
  return { slug: viewed.slug, name: viewed.name, own: viewed.own, readOnly: viewed.role !== 'ejer', query: viewed.own ? '' : `?atlet=${viewed.slug}` };
}

/** Nyt mål og vejen til Indstillinger. */
function Accessory({ readOnly }: { readOnly: boolean }) {
  return (
    <div className="flex items-center gap-2">
      {!readOnly && (
        <Link href="/maal/ny" aria-label="Nyt mål" className="glass-float grid size-11 place-items-center rounded-full text-ink transition-transform duration-100 ease-ios active:scale-[.97]">
          <Plus size={20} weight="bold" aria-hidden="true" />
        </Link>
      )}
      <MeAvatar />
    </div>
  );
}

export function GoalsPage() {
  const who = useGoalAthlete();
  const { overview, data, savedAt, offline } = useGoalOverview(who.slug, who.own);
  const { charts } = useCharts(who.slug, who.own, data);
  const today = overview?.today ?? todayIso();
  const range = timelineRange(today);
  const { timeline } = useTimeline(who.slug, who.own, range.from, range.to, data);
  const milestones = useGoalMilestones(who.slug, who.own, overview?.next?.goal.uuid, data);
  const desktop = useDesktop();
  const [selected, setSelected] = useState<string>();
  const sel = selected ?? overview?.next?.goal.uuid ?? overview?.active[0]?.goal.uuid;
  const { detail } = useGoalDetail(who.slug, who.own, desktop ? sel : undefined);
  const empty = overview && !overview.active.length && !overview.closed.length && !overview.paused.length;
  const fresh = !!overview?.coros && !overview.coros.stale;
  const rest = overview?.active.filter((s) => s.goal.uuid !== overview.next?.goal.uuid) ?? [];

  return (
    <Screen title="Mål" wide accessory={<Accessory readOnly={who.readOnly} />}>
      <AthletePicker value={who.slug} />
      {who.readOnly && <ReadOnlyNote name={who.name} />}
      <SavedAtLine savedAt={savedAt} offline={offline} />
      {overview && <PainFirst pain={overview.pain} />}
      {/* En gammel eller manglende måling står øverst; er den frisk, er den en fodnote under tallene. */}
      {overview && !fresh && <CorosAgeLine coros={overview.coros} className="mb-4" />}
      {!overview && <Muted>{offline ? 'Ingen forbindelse og ingen gemt kopi endnu.' : 'Henter …'}</Muted>}

      {overview?.next && (
        <div className="mb-3 grid items-start gap-3 lg:mb-10 lg:grid-cols-2">
          <GoalHero summary={overview.next} milestones={milestones} today={today} href={`/maal/${overview.next.goal.uuid}${who.query}`} />
          <TrendCard summary={overview.next} slug={who.slug} own={who.own} data={data} today={today} />
        </div>
      )}
      {empty && <NoGoals readOnly={who.readOnly} name={who.name} today={today} />}
      {overview && who.own && <GoalProposalBanner className="mb-3 lg:mb-10" />}
      {overview && !empty && !desktop && <GoalGroups active={rest} paused={overview.paused} closed={overview.closed} hrefOf={(s) => `/maal/${s.goal.uuid}${who.query}`} />}

      {overview && charts?.progression && (
        <Group title="Her er du nu" footer={fresh ? <CorosAgeLine coros={overview.coros} className="-mx-1" inline /> : undefined}>
          <ProgressionCards charts={charts} slug={who.slug} own={who.own} readOnly={who.readOnly} query={who.query} />
        </Group>
      )}

      {empty && !desktop && charts && <ChartCarousel charts={charts} query={who.query} />}

      {overview && !empty && !desktop && (
        <>
          {charts && <ChartCarousel charts={charts} query={who.query} />}
          <InsetList className="mb-10">
            <InsetRow href={`/maal/tidslinje${who.query}`}>
              <span className="grid size-9 shrink-0 place-items-center rounded-tile bg-surface-2 text-ink" aria-hidden="true">
                <CalendarDots size={20} weight="fill" />
              </span>
              <RowText title="Tidslinje" detail="Blokke, mål og milepæle uge for uge" />
            </InsetRow>
            <InsetRow href={`/maal/forslag${who.query}`}>
              <RowText title="Forslag fra Claude" detail="Ventende og tidligere målforslag" />
            </InsetRow>
          </InsetList>
        </>
      )}

      {overview && !empty && desktop && (
        <>
          <div className="mb-10 grid grid-cols-12 gap-8">
            <div className="col-span-7 min-w-0">
              <Group
                title="Tidslinje"
                description="4 uger tilbage og 16 frem. Vælg et mål for at se det til højre."
                action={<TimelineActions readOnly={who.readOnly} goals={overview.active.map((s) => s.goal)} query={who.query} />}
              >
                {timeline ? <TimelineGrid timeline={timeline} today={today} selected={sel} onSelect={setSelected} query={who.query} /> : <Muted>Henter …</Muted>}
              </Group>
              <GoalGroups active={overview.active} paused={overview.paused} closed={overview.closed} selected={sel} onSelect={setSelected} />
            </div>
            <aside className="col-span-5 min-w-0" aria-label="Valgt mål">
              <div className="sticky top-4 max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-card bg-bg">
                {detail ? (
                  <>
                    <div className="mb-2 flex items-center justify-between gap-3 px-1">
                      <h2 className="text-title">{detail.goal.title}</h2>
                      <Link href={`/maal/${detail.goal.uuid}${who.query}`} className={textLink}>
                        Åbn
                      </Link>
                    </div>
                    <GoalDetailView detail={detail} slug={who.slug} own={who.own} readOnly={who.readOnly} data={data} query={who.query} showPain={false} compactHeader />
                  </>
                ) : (
                  <Muted>{sel ? 'Henter …' : 'Vælg et mål.'}</Muted>
                )}
              </div>
            </aside>
          </div>

          {charts && (
            <Group title="Flere grafer">
              <div className="grid grid-cols-2 items-start gap-3">
                {(['form', 'taerskel', 'belastning', 'restitution'] as ChartId[]).filter((id) => hasData(id, charts)).map((id) => (
                  <ChartCard key={id} title={chartTitle(id)} action={<Link href={`/maal/graf/${id}${who.query}`} className={textLink}>Åbn</Link>}>
                    <ChartById id={id} charts={charts} />
                  </ChartCard>
                ))}
              </div>
            </Group>
          )}
          {!who.readOnly && (
            <ButtonLink href="/maal/forslag" small>
              Forslag fra Claude
            </ButtonLink>
          )}
        </>
      )}
    </Screen>
  );
}

function TimelineActions({ readOnly, goals, query, full = false }: { readOnly: boolean; goals: { uuid: string; title: string; target_date: string }[]; query: string; full?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center gap-2">
      {!full && (
        <Link href={`/maal/tidslinje${query}`} className={textLink}>
          Hele skærmen
        </Link>
      )}
      {!readOnly && (
        <>
          <SmallButton variant={full ? 'glass' : 'secondary'} onClick={() => setOpen(true)}>Milepæl</SmallButton>
          {open && <MilestoneSheet open onClose={() => setOpen(false)} milestone={null} goalUuid={null} defaultDate={todayIso()} goals={goals} />}
        </>
      )}
    </div>
  );
}

/** Målets egen kurve mod målet. Overskriften er konklusionen, når målingerne bærer den. */
function TrendCard({ summary: { goal, progress }, slug, own, data, today }: { summary: GoalSummary; slug: string; own: boolean; data?: ProgressData; today: string }) {
  const series = useMetricSeries(slug, own, goal.metric_key, data);
  const c = progress.criterion;
  if (!c || !series?.points.length) return null;
  const title = trendTitle(series.key, series.points, series.unit);
  const source = series.points.at(-1)!.source;
  return (
    <Card>
      <h2 className="text-[20px] leading-[26px] font-bold">{title ?? series.name}</h2>
      <p className="num mb-2 text-footnote text-ink-2">{[title && series.name, `senest ${dayLabel(series.points.at(-1)!.date, false)}`, sourceText(source)].filter(Boolean).join(' · ')}</p>
      <GoalMetricChart series={series} trend={null} direction={c.direction} target={c.target} tolerance={c.tolerance} targetDate={goal.target_date} today={today} zoom />
    </Card>
  );
}

/** Ingen mål: vejen, som den ser ud, før der står noget på den, og knappen til at sætte det første. */
function NoGoals({ readOnly, name, today }: { readOnly: boolean; name: string; today: string }) {
  return (
    <section aria-labelledby="ingen-maal" className="glass-hero mb-10 rounded-hero px-4 pt-[18px] pb-4 lg:max-w-xl">
      <Road empty stops={[{ kind: 'i-dag', date: today, title: 'I dag', at: 0.06, label: 'I dag' }, { kind: 'mål', date: today, title: 'Mål', at: 1, label: 'Mål' }]} />
      <h2 id="ingen-maal" className="mt-2 text-title">
        Ingen mål endnu
      </h2>
      <p className="mt-1 text-secondary text-ink-2">{readOnly ? `Mål kommer ind som forslag fra Claude eller oprettes af ${name} i appen.` : 'Sæt et mål med en dato, så vises vejen dertil her. Claude kan også foreslå et.'}</p>
      {!readOnly && (
        <ButtonLink href="/maal/ny" variant="primary" className="mt-4">
          Nyt mål
        </ButtonLink>
      )}
    </section>
  );
}

/** Minigrafer, der kan stryges; tryk åbner den store graf. */
function ChartCarousel({ charts, query }: { charts: NonNullable<ReturnType<typeof useCharts>['charts']>; query: string }) {
  // Km, styrke og vægt står i Fremgang; en graf uden data vises ikke.
  const list = CHARTS.filter((c) => !['km', 'styrke', 'vaegt'].includes(c.id) && hasData(c.id, charts));
  if (!list.length) return null;
  return (
    <Group title="Flere grafer">
      {/* Telefon: stryg til siden. Tablet: to ved siden af hinanden. */}
      <ul className="-mx-4 flex snap-x snap-mandatory items-start gap-3 scroll-px-4 overflow-x-auto scroll-smooth px-4 pb-1 [scrollbar-width:none] motion-reduce:scroll-auto md:mx-0 md:grid md:grid-cols-2 md:overflow-visible md:p-0">
        {list.map((c) => (
          <li key={c.id} className="w-[80%] max-w-[320px] shrink-0 snap-start md:w-auto md:max-w-none">
            <Link href={`/maal/graf/${c.id}${query}`} className="block" aria-label={`${c.title}: åbn graf`}>
              <ChartCard title={c.title}>
                <ChartById id={c.id} charts={charts} compact />
              </ChartCard>
            </Link>
          </li>
        ))}
      </ul>
    </Group>
  );
}

function GoalGroups({
  active,
  paused,
  closed,
  hrefOf,
  selected,
  onSelect,
}: {
  active: GoalSummary[];
  paused: GoalSummary[];
  closed: GoalSummary[];
  hrefOf?: (s: GoalSummary) => string;
  selected?: string;
  onSelect?: (uuid: string) => void;
}) {
  const row = (s: GoalSummary) => (
    <InsetRow key={s.goal.uuid} href={hrefOf?.(s)} onClick={onSelect ? () => onSelect(s.goal.uuid) : undefined} current={selected === s.goal.uuid} className={`min-h-16 ${selected === s.goal.uuid ? 'bg-surface-2' : ''}`}>
      {/* På en smal skærm rykker tilstanden ned under teksten. */}
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5">
        <span className="flex min-w-0 flex-1 basis-44">
          <RowText title={s.goal.title} detail={`${s.goal.priority}-mål · ${dayLabel(s.goal.target_date)}`} />
        </span>
        {s.goal.status === 'aktiv' ? <StateLabel progress={s.progress} /> : <span className="shrink-0 text-footnote text-ink-2">{s.goal.status}</span>}
      </span>
    </InsetRow>
  );
  return (
    <>
      {active.length > 0 && <InsetList className="mb-10" label={onSelect ? 'Mål' : 'Andre mål'}>{active.map(row)}</InsetList>}
      {paused.length > 0 && (
        <Group title="Pauset" small>
          <InsetList>{paused.map(row)}</InsetList>
        </Group>
      )}
      {closed.length > 0 && (
        <Group title="Afsluttede" small>
          <InsetList>{closed.map(row)}</InsetList>
        </Group>
      )}
    </>
  );
}

// ─── Undersider ─────────────────────────────────────────────────────────────

export function GoalDetailPage() {
  const [, params] = useRoute('/maal/:id');
  const who = useGoalAthlete();
  const { detail, data, savedAt, offline } = useGoalDetail(who.slug, who.own, params?.id);
  return (
    <Screen title={detail?.goal.title ?? 'Mål'} back={{ href: `/maal${who.query}`, label: 'Mål' }}>
      {who.readOnly && <ReadOnlyNote name={who.name} />}
      <SavedAtLine savedAt={savedAt} offline={offline} />
      {detail === undefined && <Muted>Henter …</Muted>}
      {detail === null && <Muted>Målet findes ikke (måske slettet).</Muted>}
      {detail && <GoalDetailView detail={detail} slug={who.slug} own={who.own} readOnly={who.readOnly} data={data} query={who.query} compactHeader />}
    </Screen>
  );
}

export function GoalTimelinePage() {
  const who = useGoalAthlete();
  const { overview, data } = useGoalOverview(who.slug, who.own);
  const today = overview?.today ?? todayIso();
  const range = timelineRange(today);
  const { timeline, savedAt, offline } = useTimeline(who.slug, who.own, range.from, range.to, data);
  const desktop = useDesktop();
  const [, navigate] = useLocation();
  return (
    <Screen title="Tidslinje" wide back={{ href: `/maal${who.query}`, label: 'Mål' }} accessory={<TimelineActions full readOnly={who.readOnly} goals={overview?.active.map((s) => s.goal) ?? []} query={who.query} />}>
      {who.readOnly && <ReadOnlyNote name={who.name} />}
      <SavedAtLine savedAt={savedAt} offline={offline} />
      {overview && <PainFirst pain={overview.pain} />}
      {!timeline && <Muted>Henter …</Muted>}
      {timeline && (desktop ? <TimelineGrid timeline={timeline} today={today} onSelect={(id) => navigate(`/maal/${id}${who.query}`)} query={who.query} /> : <TimelineList timeline={timeline} today={today} query={who.query} />)}
    </Screen>
  );
}

export function GoalChartPage() {
  const [, params] = useRoute('/maal/graf/:id');
  const who = useGoalAthlete();
  const { data } = useGoalOverview(who.slug, who.own);
  const { charts, savedAt, offline } = useCharts(who.slug, who.own, data);
  const id = (CHARTS.some((c) => c.id === params?.id) ? params!.id : 'km') as ChartId;
  return (
    <Screen title={chartTitle(id)} wide back={{ href: `/maal${who.query}`, label: 'Mål' }}>
      {who.readOnly && <ReadOnlyNote name={who.name} />}
      <SavedAtLine savedAt={savedAt} offline={offline} />
      {!charts && <Muted>Henter …</Muted>}
      {charts && (
        <>
          <Card className="mb-4">
            <ChartById id={id} charts={charts} />
          </Card>
          <CorosAgeLine coros={charts.coros} />
          <nav aria-label="Andre grafer" className="flex flex-wrap gap-2">
            {chartsFor(charts).filter((c) => c.id !== id).map((c) => (
              <ButtonLink key={c.id} href={`/maal/graf/${c.id}${who.query}`} small>
                {c.title}
              </ButtonLink>
            ))}
          </nav>
        </>
      )}
    </Screen>
  );
}
