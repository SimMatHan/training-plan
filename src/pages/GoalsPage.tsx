// Fanen Mål: oversigt (næste A-mål, resten efter prioritet, afsluttede), tidslinje, grafer og detalje.
// Fremgangen (km, styrke, vægt) står øverst og vises også uden mål. Desktop: dashboard med grafer og tidslinje og detalje side om side. Mobil: karrusel med de øvrige minigrafer.
// Smerte står altid øverst: en gul eller rød monitor går forud for al fremdrift.
import { CalendarDots, Plus } from '@phosphor-icons/react';
import { useState } from 'react';
import { Link, useLocation, useRoute, useSearch } from 'wouter';
import { dayLabel, GOAL_KIND_LABEL, PRIORITIES } from '../../shared/goals';
import type { GoalSummary } from '../../shared/progress';
import { AthletePicker, useViewedAthlete } from '../components/AthletePicker';
import { CorosAgeLine, daysLeftText, GoalProposalBanner, PainFirst, SavedAtLine, StateLabel, valueText } from '../components/GoalBits';
import { CHARTS, ChartById, ChartCard, chartTitle, hasData, type ChartId } from '../components/GoalCharts';
import { GoalDetailView } from '../components/GoalDetailView';
import { TimelineGrid, TimelineList, timelineRange } from '../components/GoalTimeline';
import { MilestoneSheet } from '../components/MilestoneSheet';
import { ProgressionCards } from '../components/Progression';
import { useCharts, useGoalDetail, useGoalOverview, useTimeline } from '../data/goals';
import { useMe } from '../lib/auth';
import { todayIso } from '../lib/dates';
import { useDesktop } from '../lib/media';
import { Avatar } from '../ui/Avatar';
import { ButtonLink, SmallButton, textLink } from '../ui/Button';
import { Card, Group, InsetList, InsetRow, RowText } from '../ui/InsetList';
import { Muted, Screen } from '../ui/Screen';
import { ReadOnlyNote } from './ProposalPage';

/** Atleten der vises: ?atlet=<slug> eller den valgte; kun ejeren kan rette. */
export function useGoalAthlete() {
  const viewed = useViewedAthlete(new URLSearchParams(useSearch()).get('atlet'));
  return { slug: viewed.slug, name: viewed.name, own: viewed.own, readOnly: viewed.role !== 'ejer', query: viewed.own ? '' : `?atlet=${viewed.slug}` };
}

function Accessory() {
  return <Avatar name={useMe().user.name} />;
}

export function GoalsPage() {
  const who = useGoalAthlete();
  const { overview, data, savedAt, offline } = useGoalOverview(who.slug, who.own);
  const { charts } = useCharts(who.slug, who.own, data);
  const today = overview?.today ?? todayIso();
  const range = timelineRange(today);
  const { timeline } = useTimeline(who.slug, who.own, range.from, range.to, data);
  const desktop = useDesktop();
  const [selected, setSelected] = useState<string>();
  const sel = selected ?? overview?.next?.goal.uuid ?? overview?.active[0]?.goal.uuid;
  const { detail } = useGoalDetail(who.slug, who.own, desktop ? sel : undefined);
  const empty = overview && !overview.active.length && !overview.closed.length && !overview.paused.length;
  const rest = overview?.active.filter((s) => s.goal.uuid !== overview.next?.goal.uuid) ?? [];

  return (
    <Screen title="Mål" wide accessory={<Accessory />}>
      <AthletePicker value={who.slug} />
      {who.readOnly && <ReadOnlyNote name={who.name} />}
      <SavedAtLine savedAt={savedAt} offline={offline} />
      {overview && <PainFirst pain={overview.pain} />}
      {who.own && <GoalProposalBanner className="mb-6" />}
      <CorosAgeLine coros={overview ? overview.coros : undefined} />
      {!overview && <Muted>{offline ? 'Ingen forbindelse og ingen gemt kopi endnu.' : 'Henter …'}</Muted>}

      {overview && charts?.progression && <ProgressionCards charts={charts} slug={who.slug} own={who.own} readOnly={who.readOnly} query={who.query} />}

      {empty && (
        <Card className="mb-10">
          <h2 className="text-title">Ingen mål endnu</h2>
          <Muted className="mt-1">
            {who.readOnly ? `${who.name} har ingen mål endnu. Mål kommer ind som forslag fra Claude eller oprettes af ${who.name} i appen.` : 'Tryk på Sæt mål på et kort ovenfor, opret et her, eller bed Claude foreslå et.'}
          </Muted>
          {!who.readOnly && (
            <ButtonLink href="/maal/ny" variant="primary" className="mt-4">
              Nyt mål
            </ButtonLink>
          )}
        </Card>
      )}

      {empty && !desktop && charts && <ChartCarousel charts={charts} query={who.query} />}

      {overview && !empty && !desktop && (
        <>
          {overview.next && <Hero summary={overview.next} href={`/maal/${overview.next.goal.uuid}${who.query}`} />}
          {charts && <ChartCarousel charts={charts} query={who.query} />}
          <GoalGroups active={rest} paused={overview.paused} closed={overview.closed} hrefOf={(s) => `/maal/${s.goal.uuid}${who.query}`} />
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
          {!who.readOnly && (
            <ButtonLink href="/maal/ny">
              <span className="inline-flex items-center gap-2">
                <Plus size={18} weight="bold" aria-hidden="true" />
                Nyt mål
              </span>
            </ButtonLink>
          )}
        </>
      )}

      {overview && !empty && desktop && (
        <>
          <div className="mb-10 grid grid-cols-12 gap-6">
            <div className="col-span-4">
              {overview.next ? (
                <Hero summary={overview.next} onClick={() => setSelected(overview.next!.goal.uuid)} />
              ) : (
                <Card>
                  <Muted>Intet aktivt A-mål fremover.</Muted>
                </Card>
              )}
            </div>
            <div className="col-span-8 grid grid-cols-2 gap-4">
              {charts &&
                (['form', 'belastning'] as ChartId[]).map((id) => (
                  <Link key={id} href={`/maal/graf/${id}${who.query}`} className="block rounded-card transition-opacity hover:opacity-90">
                    <ChartCard title={chartTitle(id)}>
                      <ChartById id={id} charts={charts} compact />
                    </ChartCard>
                  </Link>
                ))}
            </div>
          </div>

          <div className="mb-10 grid grid-cols-12 gap-6">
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
              <div className="grid grid-cols-2 gap-4">
                {(['taerskel', 'restitution'] as ChartId[]).map((id) => (
                  <ChartCard key={id} title={chartTitle(id)} action={<Link href={`/maal/graf/${id}${who.query}`} className={textLink}>Stor</Link>}>
                    <ChartById id={id} charts={charts} />
                  </ChartCard>
                ))}
              </div>
            </Group>
          )}
          {!who.readOnly && (
            <div className="flex gap-3">
              <ButtonLink href="/maal/ny" small>
                Nyt mål
              </ButtonLink>
              <ButtonLink href="/maal/forslag" small>
                Forslag fra Claude
              </ButtonLink>
            </div>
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
          <SmallButton onClick={() => setOpen(true)}>Milepæl</SmallButton>
          {open && <MilestoneSheet open onClose={() => setOpen(false)} milestone={null} goalUuid={null} defaultDate={todayIso()} goals={goals} />}
        </>
      )}
    </div>
  );
}

/** Det næste A-mål øverst. */
function Hero({ summary, href, onClick }: { summary: GoalSummary; href?: string; onClick?: () => void }) {
  const { goal, progress } = summary;
  const c = progress.criterion;
  const body = (
    <>
      <p className="text-footnote font-semibold text-brand-ink">Næste A-mål</p>
      <h2 className="mt-0.5 text-title">{goal.title}</h2>
      <p className="num mt-0.5 text-secondary text-ink-2">
        {dayLabel(goal.target_date)} · {daysLeftText(progress.daysLeft)}
      </p>
      {c && <p className="num mt-3 text-body">{c.text}</p>}
      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="num text-secondary text-ink-2">
          {progress.latest && c ? `Seneste ${valueText(c.metricKey, progress.latest.value, c.unit)} · ${dayLabel(progress.latest.date, false)}` : c ? 'Ingen målinger endnu' : 'Fremdriften vises af procesmålene'}
        </span>
        <StateLabel progress={progress} />
      </div>
    </>
  );
  return (
    <div className="mb-8">
      {href ? (
        <Link href={href} className="block rounded-card bg-surface p-5 transition-colors active:bg-surface-2">
          {body}
        </Link>
      ) : (
        <button type="button" onClick={onClick} className="block w-full rounded-card bg-surface p-5 text-left">
          {body}
        </button>
      )}
    </div>
  );
}

/** Minigrafer, der kan stryges; tryk åbner den store graf. */
function ChartCarousel({ charts, query }: { charts: NonNullable<ReturnType<typeof useCharts>['charts']>; query: string }) {
  // Km, styrke og vægt står i Fremgang; en graf uden data vises ikke.
  const list = CHARTS.filter((c) => !['km', 'styrke', 'vaegt'].includes(c.id) && hasData(c.id, charts));
  if (!list.length) return null;
  return (
    <section className="-mx-4 mb-10" aria-label="Grafer">
      <ul className="flex snap-x snap-mandatory items-start gap-3 scroll-px-4 overflow-x-auto scroll-smooth px-4 pb-1 [scrollbar-width:none] motion-reduce:scroll-auto">
        {list.map((c) => (
          <li key={c.id} className="w-[80%] max-w-[320px] shrink-0 snap-start">
            <Link href={`/maal/graf/${c.id}${query}`} className="block" aria-label={`${c.title}: åbn graf`}>
              <ChartCard title={c.title}>
                <ChartById id={c.id} charts={charts} compact />
              </ChartCard>
            </Link>
          </li>
        ))}
      </ul>
    </section>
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
    <InsetRow key={s.goal.uuid} href={hrefOf?.(s)} onClick={onSelect ? () => onSelect(s.goal.uuid) : undefined} current={selected === s.goal.uuid} className={selected === s.goal.uuid ? 'bg-surface-2' : ''}>
      <span className={`grid size-7 shrink-0 place-items-center rounded-full text-footnote font-bold ${s.goal.priority === 'A' ? 'bg-brand-red text-on-brand' : 'bg-fill text-ink'}`} aria-label={`Prioritet ${s.goal.priority}`}>
        {s.goal.priority}
      </span>
      <RowText title={s.goal.title} detail={`${GOAL_KIND_LABEL[s.goal.kind]} · ${dayLabel(s.goal.target_date)}${s.progress.criterion ? ` · ${s.progress.criterion.text}` : ''}`} />
      {s.goal.status === 'aktiv' ? <StateLabel progress={s.progress} /> : <span className="shrink-0 text-footnote text-ink-2">{s.goal.status}</span>}
    </InsetRow>
  );
  return (
    <>
      {PRIORITIES.map((p) => {
        const list = active.filter((s) => s.goal.priority === p);
        return list.length ? (
          <Group key={p} title={`${p}-mål`} small>
            <InsetList>{list.map(row)}</InsetList>
          </Group>
        ) : null;
      })}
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
          <Card className="mb-4 p-4">
            <ChartById id={id} charts={charts} />
          </Card>
          <CorosAgeLine coros={charts.coros} />
          <nav aria-label="Andre grafer" className="flex flex-wrap gap-2">
            {CHARTS.filter((c) => c.id !== id).map((c) => (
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
