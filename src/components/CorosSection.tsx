// Indstillinger → COROS: seneste værdi pr. gemt metrik og kilde, manuel indtastning og løb fra uret.
import { useState } from 'react';
import { dayLabel } from '../../shared/goals';
import { snapshotProblem } from '../../shared/goals.schema';
import { formatMetric, SOURCE_LABEL, STALE_AFTER_DAYS, STORED_METRICS, type PointSource } from '../../shared/metrics';
import { daysBetween } from '../../shared/progress';
import { saveManualMeasurement, useCorosOverview } from '../data/goals';
import { usePlan } from '../data/plan';
import { todayIso } from '../lib/dates';
import { inputHint, parseMetricInput } from '../logic/goalInput';
import { PrimaryButton } from '../ui/Button';
import { Select, TextField } from '../ui/Field';
import { Card, Group, InsetList, InsetRow, RowText, RowValue, Subheading } from '../ui/InsetList';
import { ErrorText, Muted } from '../ui/Screen';
import { groupProps, SECTIONS } from './settingsSections';

export function CorosSection() {
  const { slug } = usePlan();
  const coros = useCorosOverview(slug);
  const today = todayIso();
  const [metric, setMetric] = useState('kropsvaegt_kg');
  const [date, setDate] = useState(today);
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState<string>();
  const [busy, setBusy] = useState(false);
  const hint = inputHint(metric);
  const o = coros.value;

  async function save() {
    setError(undefined);
    setSaved(undefined);
    const value = parseMetricInput(metric, text);
    const def = STORED_METRICS.find((m) => m.key === metric)!;
    if (value === null) return setError(`Skriv værdien som ${hint.placeholder}`);
    if (date > today) return setError('Datoen ligger i fremtiden');
    const problem = snapshotProblem({ metricKey: metric, value, unit: def.unit, date }, today);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      await saveManualMeasurement(date, metric, value);
      setSaved(`Gemt: ${def.name} ${formatMetric(metric, value)} den ${dayLabel(date, false)} (manuel).`);
      setText('');
      // Oversigten kommer fra serveren; hent den igen, når målingen er synkroniseret.
      setTimeout(() => coros.reload(), 1500);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const age = o?.corosSenest ? daysBetween(o.corosSenest, today) : null;

  return (
    <Group {...groupProps(SECTIONS.coros)}>
      <InsetList className="mb-3">
        <InsetRow href="/datakilder">
          <RowText title="Datakilder" detail={!o?.forbindelse ? 'COROS, Withings, seneste hentning og huller' : o.forbindelse.status === 'aktiv' ? 'COROS er forbundet' : o.forbindelse.status === 'udløbet' ? 'Log ind på COROS igen' : 'COROS er ikke forbundet'} />
        </InsetRow>
      </InsetList>
      {coros.offline && coros.savedAt && <Muted className="mb-3 px-1">Ingen forbindelse. Viser kopien fra {new Date(coros.savedAt).toLocaleString('da-DK', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.</Muted>}
      <ErrorText className="mb-3">{!o ? coros.error : undefined}</ErrorText>
      {!o && !coros.error && <Muted className="px-1">{coros.offline ? 'Ingen forbindelse.' : 'Henter …'}</Muted>}
      {o && (
        <>
          <p className={`mb-3 px-1 text-footnote ${age != null && age > STALE_AFTER_DAYS ? 'font-medium text-ink' : 'text-ink-2'}`}>
            {o.corosSenest ? `Nyeste COROS-måling: ${dayLabel(o.corosSenest)} (${age === 0 ? 'i dag' : `${age} dage siden`}${age != null && age > STALE_AFTER_DAYS ? `, ældre end ${STALE_AFTER_DAYS} dage` : ''}).` : 'Ingen målinger fra COROS endnu.'}
          </p>
          {o.metrikker.length > 0 ? (
            <InsetList label="Seneste værdi pr. metrik">
              {o.metrikker.map((m) => (
                <InsetRow key={`${m.metricKey}-${m.kilde}`}>
                  <RowText title={STORED_METRICS.find((d) => d.key === m.metricKey)?.name ?? m.metricKey} detail={`${SOURCE_LABEL[m.kilde as PointSource] ?? m.kilde} · ${dayLabel(m.dato)}`} />
                  <RowValue primary={formatMetric(m.metricKey, m.vaerdi)} />
                </InsetRow>
              ))}
            </InsetList>
          ) : (
            <Muted className="px-1">Ingen gemte målinger endnu.</Muted>
          )}
          <InsetList className="mt-3">
            <InsetRow>
              <RowText title="Løb fra uret" detail="Logget med en COROS-aktivitet (aldrig dubleret)" />
              <RowValue primary={String(o.loebFraUret.antal)} secondary={o.loebFraUret.senest ? dayLabel(o.loebFraUret.senest) : undefined} />
            </InsetRow>
          </InsetList>
        </>
      )}

      <Subheading>Indtast selv</Subheading>
      <Card className="space-y-4">
        <Select label="Metrik" value={metric} onChange={(e) => setMetric(e.target.value)}>
          {STORED_METRICS.map((m) => (
            <option key={m.key} value={m.key}>
              {m.name}
            </option>
          ))}
        </Select>
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Dato" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
          <TextField label={`Værdi${hint.hint ? ` (${hint.hint})` : ''}`} inputMode={hint.inputMode} placeholder={hint.placeholder} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <ErrorText>{error}</ErrorText>
        {saved && <p className="text-secondary text-ink-2">{saved}</p>}
        <PrimaryButton onClick={() => void save()} disabled={busy || !text.trim()}>
          {busy ? 'Gemmer …' : 'Gem måling'}
        </PrimaryButton>
      </Card>
      <p className="mt-2 px-4 text-footnote text-ink-2">Én manuel værdi pr. dag og metrik; en ny erstatter den forrige. Import af FIT-filer kommer senere.</p>
    </Group>
  );
}
