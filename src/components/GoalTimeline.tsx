// Tidslinjen i Mål: blokke (planversioner), mål, milepæle og blokeringer. Mindst 4 uger tilbage og 12 frem.
// Desktop: uger som kolonner med ugenumre og måneder, én række pr. mål; blokeringer skraveret hen over alle rækker.
// Mobil: lodret liste pr. uge.
import type { CSSProperties } from 'react';
import { Link } from 'wouter';
import { dayLabel, MILESTONE_EMOJI, MILESTONE_KIND_LABEL, type Goal, type GoalMilestone } from '../../shared/goals';
import { addDays, daysBetween, isoWeek, mondayOf, type Timeline } from '../../shared/progress';

const MONTHS = ['januar', 'februar', 'marts', 'april', 'maj', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'december'];
const HATCH: CSSProperties = {
  backgroundImage: 'repeating-linear-gradient(135deg, color-mix(in srgb, var(--ink) 16%, transparent) 0 2px, transparent 2px 7px)',
};

export const TIMELINE_WEEKS_BACK = 4;
export const TIMELINE_WEEKS_AHEAD = 16;

/** Tidslinjens interval: fra mandag 4 uger tilbage til søndag 16 uger frem. */
export function timelineRange(today: string) {
  const monday = mondayOf(today);
  return { from: addDays(monday, -7 * TIMELINE_WEEKS_BACK), to: addDays(monday, 7 * TIMELINE_WEEKS_AHEAD - 1) };
}

const visibleGoals = (t: Timeline) => t.goals.filter((g) => !g.deleted_at && g.status !== 'droppet' && !g.parent_uuid).sort((a, b) => a.target_date.localeCompare(b.target_date));
const liveMilestones = (t: Timeline) => t.milestones.filter((m) => !m.deleted_at);

const goalHref = (g: Goal, query: string) => `/maal/${g.uuid}${query}`;

/** Desktop: gitter med uger som kolonner. */
export function TimelineGrid({ timeline, today, selected, onSelect, query = '' }: { timeline: Timeline; today: string; selected?: string; onSelect?: (uuid: string) => void; query?: string }) {
  const { from, to } = timeline;
  const total = daysBetween(from, to) + 1;
  const pos = (d: string) => `${(Math.max(0, Math.min(total, daysBetween(from, d))) / total) * 100}%`;
  const span = (a: string, b: string) => `${((Math.max(0, Math.min(total, daysBetween(from, b) + 1)) - Math.max(0, daysBetween(from, a))) / total) * 100}%`;
  const weeks: string[] = [];
  for (let m = mondayOf(from); m <= to; m = addDays(m, 7)) weeks.push(m);
  const months: { start: string; label: string }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (d === from || d.endsWith('-01')) months.push({ start: d, label: `${MONTHS[Number(d.slice(5, 7)) - 1]}${d.slice(5, 7) === '01' || d === from ? ` ${d.slice(0, 4)}` : ''}` });
  const goals = visibleGoals(timeline);
  const milestones = liveMilestones(timeline);
  const blockings = milestones.filter((m) => m.kind === 'blokering');
  const loose = milestones.filter((m) => m.kind !== 'blokering' && (!m.goal_uuid || !goals.some((g) => g.uuid === m.goal_uuid)));
  const ROW = 'relative h-11 border-t-[0.5px] border-separator';

  return (
    <div className="overflow-x-auto rounded-card bg-surface p-4" role="region" aria-label="Tidslinje">
      <div className="min-w-[640px]">
        <div className="grid grid-cols-[148px_1fr] gap-x-3">
          <div />
          {/* Måneder og ugenumre. */}
          <div className="relative h-5 text-footnote font-semibold text-ink-2">
            {months.map((m) => (
              <span key={m.start} className="absolute top-0 whitespace-nowrap" style={{ left: pos(m.start) }}>
                {m.label}
              </span>
            ))}
          </div>
          <div />
          <div className="relative mb-1 h-5">
            {weeks.map((w) => (
              <span
                key={w}
                className={`num absolute top-0 text-center text-caption ${w === mondayOf(today) ? 'font-semibold text-ink' : 'text-ink-3'}`}
                style={{ left: pos(w), width: span(w, addDays(w, 6)) }}
                title={`Uge ${isoWeek(w)}, ${dayLabel(w, false)}–${dayLabel(addDays(w, 6), false)}`}
              >
                {isoWeek(w)}
              </span>
            ))}
          </div>

          <RowLabel>Blokke</RowLabel>
          <div className={ROW}>
            <WeekLines weeks={weeks} pos={pos} />
            {timeline.blocks.map((b) => (
              <div
                key={`${b.start}-${b.version}`}
                className={`absolute top-1.5 flex h-8 items-center truncate rounded-[8px] px-2 text-footnote ${b.active ? 'bg-ink text-surface' : 'bg-fill text-ink'}`}
                style={{ left: pos(b.start < from ? from : b.start), width: span(b.start < from ? from : b.start, b.end > to ? to : b.end) }}
                title={`${b.title}, ${dayLabel(b.start)} – ${dayLabel(b.end)}`}
              >
                {b.title}
              </div>
            ))}
          </div>

          {goals.map((g) => {
            const own = milestones.filter((m) => m.goal_uuid === g.uuid && m.kind !== 'blokering');
            const raceSameDay = own.some((m) => m.kind === 'løb' && m.date === g.target_date);
            return (
              <GoalRow key={g.uuid} goal={g} selected={selected === g.uuid} onSelect={onSelect} href={goalHref(g, query)}>
                <WeekLines weeks={weeks} pos={pos} />
                {own.map((m) => (
                  <MilestoneDot key={m.uuid} m={m} left={pos(m.date)} />
                ))}
                {!raceSameDay && (
                  <span className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 text-[18px]" style={{ left: pos(g.target_date) }} title={`${g.title}: ${dayLabel(g.target_date)}`} aria-hidden="true">
                    🎯
                  </span>
                )}
              </GoalRow>
            );
          })}

          {loose.length > 0 && (
            <>
              <RowLabel>Andre milepæle</RowLabel>
              <div className={ROW}>
                <WeekLines weeks={weeks} pos={pos} />
                {loose.map((m) => (
                  <MilestoneDot key={m.uuid} m={m} left={pos(m.date)} />
                ))}
              </div>
            </>
          )}

          {/* Blokeringer skraveret hen over alle rækker, og i dag som en lodret streg. */}
          <div />
          <div className="pointer-events-none relative -mt-px" style={{ height: 0 }}>
            <Overlay rows={goals.length + 1 + (loose.length > 0 ? 1 : 0)}>
              {blockings.map((b) => (
                <div key={b.uuid} className="absolute inset-y-0 rounded-[4px]" style={{ left: pos(b.date), width: span(b.date, b.end_date ?? b.date), ...HATCH }} title={`⛔ ${b.title}`}>
                  <span className="absolute -top-0.5 left-1 truncate text-caption text-ink-2">⛔ {b.title}</span>
                </div>
              ))}
              <div className="absolute inset-y-0 w-0 border-l-[1.5px] border-brand-red" style={{ left: pos(today) }}>
                <span className="absolute -bottom-4 -translate-x-1/2 text-caption font-semibold text-brand-red">i dag</span>
              </div>
            </Overlay>
          </div>
        </div>
        <TimelineLegend />
      </div>
    </div>
  );
}

/** Overlayet ligger hen over rækkerne (højden er rækkerne × 44 px). */
function Overlay({ rows, children }: { rows: number; children: React.ReactNode }) {
  return (
    <div className="absolute inset-x-0" style={{ bottom: 0, height: rows * 44 }}>
      {children}
    </div>
  );
}

function RowLabel({ children }: { children: React.ReactNode }) {
  return <div className="flex h-11 items-center border-t-[0.5px] border-separator text-footnote text-ink-2">{children}</div>;
}

function GoalRow({ goal, selected, onSelect, href, children }: { goal: Goal; selected: boolean; onSelect?: (uuid: string) => void; href: string; children: React.ReactNode }) {
  const label = (
    <>
      <span className={`grid size-6 shrink-0 place-items-center rounded-full text-caption font-bold ${goal.priority === 'A' ? 'bg-brand-red text-on-brand' : 'bg-fill text-ink'}`}>{goal.priority}</span>
      <span className="truncate">{goal.title}</span>
    </>
  );
  return (
    <>
      {onSelect ? (
        <button type="button" onClick={() => onSelect(goal.uuid)} aria-pressed={selected} className={`flex h-11 min-w-0 items-center gap-2 border-t-[0.5px] border-separator text-left text-footnote font-medium ${selected ? 'text-ink' : 'text-ink-2'}`}>
          {label}
        </button>
      ) : (
        <Link href={href} className="flex h-11 min-w-0 items-center gap-2 border-t-[0.5px] border-separator text-footnote font-medium">
          {label}
        </Link>
      )}
      <div className={`relative h-11 border-t-[0.5px] border-separator ${selected ? 'bg-surface-2' : ''}`}>{children}</div>
    </>
  );
}

function WeekLines({ weeks, pos }: { weeks: string[]; pos: (d: string) => string }) {
  return (
    <>
      {weeks.map((w) => (
        <span key={w} aria-hidden="true" className="absolute inset-y-0 w-0 border-l-[0.5px] border-separator" style={{ left: pos(w) }} />
      ))}
    </>
  );
}

function MilestoneDot({ m, left }: { m: GoalMilestone; left: string }) {
  return (
    <span className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 text-[16px]" style={{ left }} title={`${MILESTONE_KIND_LABEL[m.kind]}: ${m.title}, ${dayLabel(m.date)}`}>
      <span aria-hidden="true">{MILESTONE_EMOJI[m.kind]}</span>
      <span className="sr-only">
        {MILESTONE_KIND_LABEL[m.kind]}: {m.title}, {dayLabel(m.date)}
      </span>
    </span>
  );
}

function TimelineLegend() {
  return (
    <ul className="mt-6 flex flex-wrap gap-x-4 gap-y-1 text-footnote text-ink-2" aria-label="Forklaring">
      <li>🎯 Måldato</li>
      <li>🏁 Løb</li>
      <li>✅ Checkpoint</li>
      <li>📏 Test</li>
      <li>📌 Aftale</li>
      <li className="flex items-center gap-1.5">
        <span className="inline-block h-3 w-5 rounded-[3px]" style={HATCH} aria-hidden="true" />
        Blokering
      </li>
      <li className="flex items-center gap-1.5">
        <span className="inline-block h-3 w-5 rounded-[3px] bg-ink" aria-hidden="true" />
        Aktiv blok
      </li>
    </ul>
  );
}

/** Mobil: én række pr. uge, fra 4 uger tilbage. */
export function TimelineList({ timeline, today, query = '' }: { timeline: Timeline; today: string; query?: string }) {
  const goals = visibleGoals(timeline);
  const milestones = liveMilestones(timeline);
  const weeks: string[] = [];
  for (let m = mondayOf(timeline.from); m <= timeline.to; m = addDays(m, 7)) weeks.push(m);
  const thisWeek = mondayOf(today);
  let lastMonth = '';

  return (
    <ol className="space-y-1" aria-label="Tidslinje pr. uge">
      {weeks.map((w) => {
        const end = addDays(w, 6);
        const month = MONTHS[Number(end.slice(5, 7)) - 1];
        const showMonth = month !== lastMonth;
        lastMonth = month;
        const blocksStarting = timeline.blocks.filter((b) => b.start >= w && b.start <= end);
        const items = [
          ...goals.filter((g) => g.target_date >= w && g.target_date <= end && !milestones.some((m) => m.goal_uuid === g.uuid && m.kind === 'løb' && m.date === g.target_date)).map((g) => ({ date: g.target_date, key: g.uuid, node: <GoalItem goal={g} href={goalHref(g, query)} /> })),
          ...milestones
            .filter((m) => m.kind !== 'blokering' && m.date >= w && m.date <= end)
            .map((m) => {
              const goal = goals.find((g) => g.uuid === m.goal_uuid);
              return {
                date: m.date,
                key: m.uuid,
                node: (
                  <span>
                    <span aria-hidden="true">{MILESTONE_EMOJI[m.kind]} </span>
                    <span className="sr-only">{MILESTONE_KIND_LABEL[m.kind]}: </span>
                    {m.title}
                    {goal && m.kind === 'løb' && m.date === goal.target_date && <span className="text-ink-2"> ({goal.priority})</span>}
                    <span className="text-ink-2"> · {dayLabel(m.date, false)}</span>
                  </span>
                ),
              };
            }),
        ].sort((a, b) => a.date.localeCompare(b.date));
        const blockings = milestones.filter((m) => m.kind === 'blokering' && m.date <= end && (m.end_date ?? m.date) >= w);
        const isNow = w === thisWeek;
        return (
          <li key={w}>
            {showMonth && <h3 className="mt-4 mb-1 px-1 text-footnote font-semibold text-ink-2 first:mt-0">{month.replace(/^./, (c) => c.toUpperCase())} {end.slice(0, 4)}</h3>}
            <div className={`rounded-[12px] px-3 py-2 ${isNow ? 'bg-surface ring-[1.5px] ring-brand-red' : w < thisWeek ? 'bg-surface/60' : 'bg-surface'}`} aria-current={isNow ? 'date' : undefined}>
              <div className="flex items-baseline justify-between gap-2 text-footnote">
                <span className={`num shrink-0 font-semibold whitespace-nowrap ${isNow ? 'text-ink' : 'text-ink-2'}`}>
                  Uge {isoWeek(w)}
                  {isNow && ' · denne uge'}
                </span>
                <span className="num truncate text-ink-3">
                  {dayLabel(w, false)}–{dayLabel(end, false)}
                </span>
              </div>
              {blocksStarting.map((b) => (
                <p key={`b-${b.version}`} className="mt-1 text-secondary">
                  <span className={`mr-1.5 inline-block size-2.5 rounded-full ${b.active ? 'bg-ink' : 'bg-ink-3'}`} aria-hidden="true" />
                  Blok starter: {b.title}
                </p>
              ))}
              {blockings.map((b) => (
                <p key={b.uuid} className="mt-1 rounded-[8px] px-2 py-1 text-secondary" style={HATCH}>
                  ⛔ {b.title} · {dayLabel(b.date, false)}
                  {b.end_date && b.end_date !== b.date && ` – ${dayLabel(b.end_date, false)}`}
                </p>
              ))}
              {items.map((i) => (
                <p key={i.key} className="mt-1 text-secondary">
                  {i.node}
                </p>
              ))}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function GoalItem({ goal, href }: { goal: Goal; href: string }) {
  return (
    <Link href={href} className="font-medium underline-offset-2 hover:underline">
      <span aria-hidden="true">🎯 </span>
      {goal.title} <span className="text-ink-2">({goal.priority}) · {dayLabel(goal.target_date, false)}</span>
    </Link>
  );
}
