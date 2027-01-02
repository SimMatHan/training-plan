// Datakilder: forbindelsen til COROS (login, seneste hentning, historik) og Withings (vægten), hvilke dage der mangler data, og egne logs.
import { useEffect, useState } from 'react';
import { useSearch } from 'wouter';
import { DEFAULT_REMINDER_DAYS, measurementDue } from '../../shared/mobility';
import { coverage } from '../../shared/coros';
import { BODY_METRICS, formatMetric, getMetric, SOURCE_LABEL, sourceRank } from '../../shared/metrics';
import type { MetricSnapshot } from '../../shared/goals';
import { assessPain } from '../../shared/pain';
import type { ProgressData } from '../../shared/progress';
import { CoverageRows, dayName, METRIC_SHORT } from '../components/dashboard/Dashboard';
import { connectCoros, disconnectCoros, useCoros, type CorosState } from '../data/coros';
import { useProgressData } from '../data/goals';
import { useWithings } from '../data/withings';
import { useMobilityTrends } from '../data/health';
import { useMobilityTests, usePlan } from '../data/plan';
import { SourceCard } from '../components/SourceCard';
import { WithingsCard } from '../components/WithingsCard';
import { Card, Group, InsetList, InsetRow, RowText, RowValue } from '../ui/InsetList';
import { Muted, Screen } from '../ui/Screen';

const DAYS = 90;
/** Beskeden efter et login. Den om afbrudt, fejl og login er ens for COROS og Withings. */
const OK = { coros: 'COROS er forbundet. Den første hentning tager op til et par minutter.', withings: 'Withings er forbundet. Dine vejninger hentes nu.' };
const RESULT: Record<string, string> = {
  afbrudt: 'Login blev afbrudt. Intet er ændret.',
  fejl: 'Login lykkedes ikke. Prøv igen; et login gælder i 10 minutter.',
  login: 'Log ind i Træningsnav i den samme browser, og prøv så igen.',
};

export function SourcesPage() {
  const { slug } = usePlan();
  const coros = useCoros(slug);
  const withings = useWithings(slug);
  const data = useProgressData();
  const search = useSearch();
  // Læses én gang og fjernes fra adressen, så beskeden ikke kommer igen ved genindlæsning.
  const [result] = useState(() => {
    const q = new URLSearchParams(search);
    const source = q.has('withings') ? 'withings' : 'coros';
    const r = q.get(source);
    return r === 'ok' ? OK[source] : r ? RESULT[r] : undefined;
  });
  useEffect(() => {
    if (result) history.replaceState(null, '', '/datakilder');
  }, [result]);

  return (
    <Screen title="Datakilder" back={{ href: '/', label: 'I dag' }} tabbar>
      {result && (
        <p role="status" className="mb-4 rounded-card bg-surface px-4 py-3 text-secondary font-medium">
          {result}
        </p>
      )}
      {data && (
        <Group title="Forbindelser">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:items-start">
            {coros.uses && <CorosCard slug={slug} coros={coros} today={data.today} />}
            <WithingsCard slug={slug} withings={withings} today={data.today} />
          </div>
        </Group>
      )}
      {data && <BodyList data={data} />}
      {data && coros.uses && <CoverageCard data={data} />}
      {data && <OwnLogs data={data} />}
      {!data && <Muted className="px-1">Henter …</Muted>}
    </Screen>
  );
}

function CorosCard({ slug, coros, today }: { slug: string; coros: CorosState; today: string }) {
  const c = coros.connection;
  return (
    <SourceCard
      name="COROS"
      source={coros}
      today={today}
      intro="Log ind hos COROS én gang, så henter Træningsnav selv søvn, HRV, hvilepuls, restitution, belastning, vægt og dine træninger flere gange om dagen. Appen læser kun; intet ændres i COROS, og steder gemmes ikke."
      connect={() => connectCoros(slug)}
      disconnect={() => disconnectCoros(slug)}
    >
      {c?.backfill && c.status === 'aktiv' && (
        <div className="mt-4">
          <p className="num mb-1.5 text-footnote text-ink-2">
            Historik: {c.backfill.done} af {c.backfill.total} dage hentet
          </p>
          <div role="progressbar" aria-label="Historik hentet" aria-valuemin={0} aria-valuemax={c.backfill.total} aria-valuenow={c.backfill.done} className="h-1.5 overflow-hidden rounded-full bg-fill">
            <span className="block h-full rounded-full bg-brand-red" style={{ width: `${(c.backfill.done / c.backfill.total) * 100}%` }} />
          </div>
        </div>
      )}
    </SourceCard>
  );
}

/** Vægt og kropssammensætning: seneste måling og hvor den kommer fra. */
function BodyList({ data }: { data: ProgressData }) {
  // Én pr. dag, nyeste først: samme rækkefølge af kilder som i graferne.
  const body = ['kropsvaegt_kg', ...BODY_METRICS].map((key) => {
    const byDate = new Map<string, MetricSnapshot>();
    for (const s of data.snapshots) if (s.metric_key === key && !s.deleted_at && (!byDate.has(s.date) || sourceRank(s.source) < sourceRank(byDate.get(s.date)!.source))) byDate.set(s.date, s);
    return { key, days: [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date)) };
  });
  return (
    <Group title="Vægt og krop">
      <InsetList>
        {body
          .filter((m) => m.key === 'kropsvaegt_kg' || m.days.length)
          .map(({ key, days: [latest, ...rest] }) => (
            <InsetRow key={key} href="/maal/graf/vaegt">
              <RowText title={key === 'kropsvaegt_kg' ? 'Vægt' : getMetric(key)!.name} detail={latest ? `Senest ${dayName(latest.date, data.today)} (${SOURCE_LABEL[latest.source]}) · ${rest.length + 1} i alt` : 'Ingen vejninger endnu'} />
              {latest && <RowValue primary={formatMetric(key, latest.value)} />}
            </InsetRow>
          ))}
      </InsetList>
    </Group>
  );
}

function CoverageCard({ data }: { data: ProgressData }) {
  const rows = coverage(data.snapshots, data.today, DAYS);
  const any = rows.some((r) => r.latest);
  // Et hul er dage uden data efter den første måling; før den fandtes der ingen data at mangle.
  const gaps = rows.flatMap((r) => {
    const first = r.days.findIndex((d) => d.has);
    const missing = first < 0 ? 0 : r.days.slice(first).filter((d) => !d.has).length;
    return missing ? [`${METRIC_SHORT[r.metricKey]} (${missing})`] : [];
  });
  return (
    <Group title="Målinger fra uret" description={`Dage med data de seneste ${DAYS} dage.`} footer={any ? 'Ældste dag til venstre. De lyse stykker er dage uden måling.' : undefined}>
      <Card>
        {any ? (
          <>
            <CoverageRows data={data} days={DAYS} />
            <p className="num mt-4 text-footnote text-ink-2">{gaps.length ? `Dage uden data siden første måling: ${gaps.join(', ')}.` : 'Ingen huller siden første måling.'}</p>
          </>
        ) : (
          <Muted>Ingen målinger fra COROS endnu.</Muted>
        )}
      </Card>
    </Group>
  );
}

function OwnLogs({ data }: { data: ProgressData }) {
  const tests = useMobilityTests();
  const trends = useMobilityTrends(tests);
  const { active } = usePlan();
  const reminder = active?.plan.mobility?.measurement?.reminderDays ?? DEFAULT_REMINDER_DAYS;
  const done = data.workouts.filter((w) => w.finished_at && !w.skipped_at && w.type !== 'mobilitet');
  const last = done.map((w) => w.date).sort().at(-1);
  const since = new Date(Date.parse(data.today + 'T00:00:00Z') - 30 * 86_400_000).toISOString().slice(0, 10);
  const recent = done.filter((w) => w.date > since);
  return (
    <Group title="Dine egne logs">
      <InsetList>
        <InsetRow href="/historik">
          <RowText title="Træninger" detail={last ? `Senest ${dayName(last, data.today)}` : 'Ingen endnu'} />
          <RowValue primary={recent.length} secondary="30 dage" />
        </InsetRow>
        {data.monitors
          .filter((m) => m.active)
          .map((m) => {
            const all = assessPain(data.workouts, data.painScores, m);
            const scored = new Set(all.filter((a) => a.during != null).map((a) => a.workoutUuid));
            const missing = recent.filter((w) => !scored.has(w.uuid)).length;
            return (
              <InsetRow key={m.id}>
                <RowText title={`Smerte: ${m.label.toLowerCase()}`} detail={!recent.length ? 'Ingen træninger de seneste 30 dage' : missing ? `${missing} af ${recent.length} træninger mangler en score` : 'Score på alle træninger'} />
              </InsetRow>
            );
          })}
        {trends?.map(({ test, points }) => {
          const { due, days } = measurementDue(points, data.today, reminder);
          return (
            <InsetRow key={test.id} href={`/mobilitet?tilbage=/datakilder#test-${test.id}`}>
              <RowText title={test.name} detail={days == null ? 'Ingen målinger endnu' : `Målt ${days === 0 ? 'i dag' : days === 1 ? 'i går' : `for ${days} dage siden`}${due ? ', tid til en ny' : ''}`} />
            </InsetRow>
          );
        })}
      </InsetList>
    </Group>
  );
}
