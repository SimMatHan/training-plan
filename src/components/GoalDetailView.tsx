// Ét mål: kriterium, baseline, seneste værdi (kilde og alder), tilstand med punkterne og perioden den bygger på,
// den nødvendige takt, noter, graf, km-rampe, procesmål og milepæle. Kun ejeren kan rette; en træner ser det hele.
import { PencilSimple, Plus } from '@phosphor-icons/react';
import { useState } from 'react';
import { Link } from 'wouter';
import { dayLabel, GOAL_KIND_LABEL, MILESTONE_EMOJI, MILESTONE_KIND_LABEL, type GoalMilestone } from '../../shared/goals';
import { formatMetric } from '../../shared/metrics';
import { formatDuration } from '../../shared/pace';
import type { GoalDetail, GoalSummary, ProgressData } from '../../shared/progress';
import { useMetricSeries } from '../data/goals';
import { todayIso } from '../lib/dates';
import { formatDecimal } from '../logic/numbers';
import { ButtonLink, SmallButton } from '../ui/Button';
import { Card, Group, InsetList, InsetRow, RowText, RowValue } from '../ui/InsetList';
import { GoalMetricChart, KmChart, ProcessChart, WeightChart } from './GoalCharts';
import { ageText, CorosAgeLine, daysLeftText, PainFirst, sourceText, StateLabel, valueText } from './GoalBits';
import { MilestoneSheet } from './MilestoneSheet';

export function GoalDetailView({
  detail,
  slug,
  own,
  readOnly,
  data,
  query = '',
  showPain = true,
  compactHeader = false,
}: {
  detail: GoalDetail;
  slug: string;
  own: boolean;
  readOnly: boolean;
  data?: ProgressData;
  query?: string;
  showPain?: boolean;
  compactHeader?: boolean;
}) {
  const { goal, progress } = detail;
  const [editing, setEditing] = useState<GoalMilestone | 'new' | null>(null);
  const c = progress.criterion;
  const unit = c?.unit;
  const fmt = (v: number) => (c ? valueText(c.metricKey, v, unit) : formatDecimal(v));
  const perWeek = (v: number) => {
    const sign = v > 0 ? '+' : v < 0 ? '−' : '';
    const abs = Math.abs(v);
    if (c && /_sek/.test(c.metricKey)) return `${sign}${Math.round(abs)} sek/uge`;
    if (c && c.metricKey.includes('andel')) return `${sign}${formatDecimal(Math.round(abs * 1000) / 10)} %-point/uge`;
    return `${sign}${formatDecimal(Math.round(abs * 100) / 100)} ${unit ?? ''}/uge`;
  };
  const p = progress.projection;
  const todayIsoDate = data?.today ?? todayIso();

  return (
    <div>
      {showPain && <PainFirst pain={detail.pain} />}
      <p className="mb-1 px-1 text-footnote text-ink-2">
        {GOAL_KIND_LABEL[goal.kind]} · Prioritet {goal.priority} · {goal.status}
        {goal.source === 'claude' && ' · fra Claude'}
      </p>
      {!compactHeader && <h2 className="mb-1 px-1 text-title">{goal.title}</h2>}
      <p className="num mb-5 px-1 text-secondary text-ink-2">
        {dayLabel(goal.target_date)} · {daysLeftText(progress.daysLeft)}
      </p>

      <InsetList className="mb-6" label="Fremdrift">
        {c ? (
          <>
            <InsetRow>
              <RowText title="Kriterium" detail={c.text} />
            </InsetRow>
            <InsetRow>
              <RowText title="Baseline" detail={progress.baseline ? `${dayLabel(progress.baseline.date)} · ${sourceText(progress.baseline.source)}` : undefined} />
              <RowValue primary={progress.baseline ? fmt(progress.baseline.value) : '–'} />
            </InsetRow>
            <InsetRow>
              <RowText
                title={goal.metric_key === 'kropsvaegt_kg' ? 'Seneste (7-dages snit)' : 'Seneste'}
                detail={progress.latest ? `${dayLabel(progress.latest.date)} · ${sourceText(progress.latest.source)} · ${ageText(progress.latest.ageDays)}` : 'Ingen målinger endnu'}
              />
              <RowValue primary={progress.latest ? fmt(progress.latest.value) : '–'} secondary={progress.latest?.stale ? 'gammel' : undefined} />
            </InsetRow>
            <InsetRow>
              <RowText title="Mål" detail={dayLabel(goal.target_date)} />
              <RowValue primary={c.direction === 'hold' ? `${fmt(c.target)} ± ${formatDecimal(c.tolerance ?? 0)}` : fmt(c.target)} secondary={daysLeftText(progress.daysLeft)} />
            </InsetRow>
            {progress.requiredPerWeek != null && progress.daysLeft > 0 && (
              <InsetRow>
                <RowText title="Kræver" detail="fra seneste værdi til måldatoen" />
                <RowValue primary={perWeek(progress.requiredPerWeek)} />
              </InsetRow>
            )}
            {progress.raceResult && (
              <InsetRow>
                <RowText title="Løbstid" detail={`${dayLabel(progress.raceResult.date)} · ${formatDecimal(progress.raceResult.distanceKm)} km · fra uret`} />
                <RowValue primary={formatDuration(progress.raceResult.durationSec)} />
              </InsetRow>
            )}
          </>
        ) : (
          <InsetRow>
            <RowText title="Intet tal" detail="Fremdriften vises af procesmålene nedenfor" />
          </InsetRow>
        )}
      </InsetList>

      {p && (
        <Card className="mb-6 p-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-headline">Tendens</h3>
            <StateLabel progress={progress} />
          </div>
          <p className="num mt-1 text-secondary text-ink-2">{p.reason}</p>
          {p.perWeek != null && p.projected != null && (
            <p className="num mt-1 text-secondary">
              {perWeek(p.perWeek)} · {fmt(p.projected)} på måldatoen ifølge tendensen
            </p>
          )}
          {p.points.length > 0 && (
            <details className="mt-2 text-footnote">
              <summary className="cursor-pointer text-ink-2">Punkterne ({p.points.length})</summary>
              <ul className="num mt-1 grid grid-cols-2 gap-x-4 text-ink-2">
                {p.points.map((pt) => (
                  <li key={pt.date}>
                    {dayLabel(pt.date, false)}: <span className="text-ink">{fmt(pt.value)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <p className="mt-2 text-footnote text-ink-3">Lineær tendens over de seneste 6 uger, mindst 4 punkter. Ingen punkter opfindes; huller udfyldes ikke.</p>
        </Card>
      )}

      {progress.notes.length > 0 && (
        <ul className="mb-6 space-y-1 px-1 text-secondary text-ink-2">
          {progress.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}

      {goal.metric_key && detail.series && c && (
        <Group title="Graf" small>
          <Card className="p-4">
            {goal.metric_key === 'kropsvaegt_kg' && detail.trend ? (
              <WeightChart
                compact={false}
                charts={{ weight: { daily: detail.series, avg: detail.trend, goal: { uuid: goal.uuid, title: goal.title, direction: goal.direction, target_value: goal.target_value, target_tolerance: goal.target_tolerance, target_date: goal.target_date } } }}
              />
            ) : (
              <GoalMetricChart series={detail.series} trend={null} direction={c.direction} target={c.target} tolerance={c.tolerance} targetDate={goal.target_date} today={todayIsoDate} />
            )}
          </Card>
          {['vo2max', 'prognose', 'taerskel', 'hvilepuls', 'hrv', 'soevn', 'kropsvaegt', 'traeningsbelastning', 'belastningsratio'].some((k) => goal.metric_key!.startsWith(k)) && <CorosAgeLine coros={detail.coros} className="mt-2" />}
        </Group>
      )}

      {detail.ramp && detail.ramp.length > 0 && (
        <Group title="Km-rampe" description="Planlagt mod løbet pr. uge. Loftet er forrige uges km + 10 %." small>
          <Card className="p-4">
            <KmChart weeks={detail.ramp} today={todayIsoDate} />
          </Card>
        </Group>
      )}

      {(detail.processGoals.length > 0 || !c) && (
        <Group title="Procesmål" small>
          <div className="space-y-3">
            {detail.processGoals.map((pg) => (
              <ProcessGoalCard key={pg.goal.uuid} summary={pg} slug={slug} own={own} data={data} readOnly={readOnly} query={query} />
            ))}
            {detail.processGoals.length === 0 && <p className="px-1 text-secondary text-ink-2">Intet procesmål endnu.</p>}
          </div>
        </Group>
      )}

      <Group
        title="Milepæle"
        small
        action={
          !readOnly && (
            <SmallButton onClick={() => setEditing('new')}>
              <span className="inline-flex items-center gap-1">
                <Plus size={16} weight="bold" aria-hidden="true" />
                Milepæl
              </span>
            </SmallButton>
          )
        }
      >
        {detail.milestones.length ? (
          <InsetList>
            {detail.milestones.map((m) => (
              <InsetRow key={m.uuid} onClick={readOnly ? undefined : () => setEditing(m)} chevron={!readOnly}>
                <span aria-hidden="true" className="w-6 shrink-0 text-center text-[18px]">
                  {MILESTONE_EMOJI[m.kind]}
                </span>
                <RowText
                  title={m.title}
                  detail={[`${MILESTONE_KIND_LABEL[m.kind]} · ${dayLabel(m.date)}${m.end_date && m.end_date !== m.date ? ` – ${dayLabel(m.end_date)}` : ''}`, m.criteria, m.outcome && `Udfald: ${m.outcome}`].filter(Boolean).join(' · ')}
                />
              </InsetRow>
            ))}
          </InsetList>
        ) : (
          <p className="px-1 text-secondary text-ink-2">Ingen milepæle.</p>
        )}
      </Group>

      {goal.note && (
        <Group title="Note" small>
          <Card className="whitespace-pre-line text-body">{goal.note}</Card>
        </Group>
      )}

      {readOnly ? (
        <p className="px-1 text-secondary text-ink-2">Som træner kan du se målet. Ændringer foreslås via Claude og godkendes af atleten.</p>
      ) : (
        <ButtonLink href={`/maal/${goal.uuid}/ret`}>
          <span className="inline-flex items-center gap-2">
            <PencilSimple size={18} weight="bold" aria-hidden="true" />
            Ret mål
          </span>
        </ButtonLink>
      )}

      {!readOnly && editing && <MilestoneSheet open onClose={() => setEditing(null)} milestone={editing === 'new' ? null : editing} goalUuid={goal.uuid} defaultDate={goal.target_date} />}
    </div>
  );
}

function ProcessGoalCard({ summary, slug, own, data, readOnly, query }: { summary: GoalSummary; slug: string; own: boolean; data?: ProgressData; readOnly: boolean; query: string }) {
  const { goal, progress } = summary;
  const series = useMetricSeries(slug, own, goal.metric_key, data);
  const andel = goal.metric_key?.includes('andel');
  return (
    <Card className="p-4">
      <div className="mb-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-headline">{goal.title}</h4>
          <p className="num text-footnote text-ink-2">
            {progress.criterion?.text}
            {progress.latest && ` · seneste ${formatMetric(goal.metric_key!, progress.latest.value)}`}
            {goal.status !== 'aktiv' && ` · ${goal.status}`}
          </p>
        </div>
        <StateLabel progress={progress} />
      </div>
      {series && (andel ? <ProcessChart series={series} target={goal.target_value} /> : <GoalMetricChart series={series} trend={null} direction={goal.direction ?? 'max'} target={goal.target_value ?? 0} tolerance={goal.target_tolerance} targetDate={goal.target_date} today={data?.today ?? todayIso()} />)}
      {!readOnly && (
        <Link href={`/maal/${goal.uuid}/ret${query}`} className="mt-2 inline-block text-footnote font-semibold text-brand-red">
          Ret procesmål
        </Link>
      )}
    </Card>
  );
}
