// Nyt eller ret mål. Kun atleten selv (en træner foreslår via Claude). Valideres med samme skema som Worker'en, før
// noget skrives, så udbakken aldrig går i stå på et ugyldigt mål. Et mål uden tal skal have et procesmål.
import { useState } from 'react';
import { useLocation, useRoute, useSearch } from 'wouter';
import { dayLabel, GOAL_KIND_LABEL, GOAL_KINDS, GOAL_STATUSES, PRIORITIES, type Direction, type Goal, type GoalKind, type GoalStatus, type Priority } from '../../shared/goals';
import { defaultDirection, formatMetric, METRICS, metricKey, metricsForAthlete, parseMetricKey, type MetricDef } from '../../shared/metrics';
import { latestValue, type ProgressData } from '../../shared/progress';
import { deleteGoal, draftProblems, saveGoals, useProgressData, type GoalDraft } from '../data/goals';
import { usePlan } from '../data/plan';
import { formatMetricInput, inputHint, parseMetricInput } from '../logic/goalInput';
import { PrimaryButton, TextButton } from '../ui/Button';
import { Select, TextArea, TextField } from '../ui/Field';
import { Card, Group } from '../ui/InsetList';
import { ErrorText, Muted, Screen } from '../ui/Screen';
import { Segmented } from '../ui/Segmented';
import { useGoalAthlete } from './GoalsPage';

/** For tal pr. uge er det seneste punkt den sidste hele uge. */
const WEEKLY_LABEL: Record<string, string> = { km_uge: 'Seneste hele uge', langtur_km: 'Seneste hele uge' };

const DIRECTION_LABEL: Record<Direction, string> = { min: 'Højst (≤)', max: 'Mindst (≥)', hold: 'Hold (±)' };

/** Formularens tilstand: tal som tekst, så brugeren kan skrive "1:45:00". */
interface Form {
  title: string;
  kind: GoalKind;
  priority: Priority;
  target_date: string;
  status: GoalStatus;
  /** Metrikkens præfiks ('' = ikke valgt, 'none' = intet tal) og parameter. */
  metric: string;
  param: string;
  direction: Direction | null;
  target: string;
  tolerance: string;
  note: string;
}

const emptyForm = (kind: GoalKind = 'løb'): Form => ({ title: '', kind, priority: 'B', target_date: '', status: 'aktiv', metric: '', param: '', direction: null, target: '', tolerance: '', note: '' });

function fromGoal(g: Goal): Form {
  const parsed = g.metric_key ? parseMetricKey(g.metric_key) : null;
  return {
    title: g.title,
    kind: g.kind,
    priority: g.priority,
    target_date: g.target_date,
    status: g.status,
    metric: parsed?.def.key ?? 'none',
    param: parsed?.param != null ? String(parsed.param) : '',
    direction: g.direction,
    target: g.metric_key ? formatMetricInput(g.metric_key, g.target_value) : '',
    tolerance: g.metric_key ? formatMetricInput(g.metric_key, g.target_tolerance) : '',
    note: g.note ?? '',
  };
}

/** Metrikken valgt i formularen (uden parameter; getMetric kræver øvelsen, testen eller monitoren med). */
const metricDef = (key: string) => METRICS.find((m) => m.key === key);

const metricsFor = (kind: GoalKind, usesCoros?: boolean) => metricsForAthlete(usesCoros).filter((m) => (kind === 'andet' ? true : m.goalKinds.includes(kind)) && m.key !== 'kropsvaegt_7d_snit');

/** Formularen → et mål-udkast (med parametre, enhed og baseline). */
function toDraft(f: Form, prev: Goal | undefined, data: ProgressData | undefined, mobilityUnit: (id: number) => string | null, parent: string | null): GoalDraft {
  const def = f.metric && f.metric !== 'none' ? metricDef(f.metric) : undefined;
  const key = def ? (def.param ? (f.param ? metricKey(def.key, def.param === 'exercise' ? f.param : Number(f.param)) : null) : def.key) : null;
  const direction = key ? (f.direction ?? (def ? defaultDirection(def) : null)) : null;
  const target = key ? parseMetricInput(key, f.target) : null;
  const tolerance = key && direction === 'hold' ? parseMetricInput(key, f.tolerance) : null;
  const keepBaseline = prev && prev.metric_key === key;
  const base = key && !keepBaseline && data ? latestValue(data, key, data.today) : null;
  return {
    uuid: prev?.uuid,
    title: f.title.trim(),
    kind: f.kind,
    exercise_id: f.kind === 'styrke' ? (def?.param === 'exercise' ? f.param || null : prev?.exercise_id ?? (f.param || null)) : null,
    parent_uuid: parent,
    priority: f.priority,
    target_date: f.target_date,
    metric_key: key,
    target_value: key ? target : null,
    target_tolerance: tolerance,
    unit: def?.param === 'mobilityTest' && f.param ? mobilityUnit(Number(f.param)) : null,
    direction,
    baseline_value: keepBaseline ? prev.baseline_value : (base?.value ?? null),
    baseline_date: keepBaseline ? prev.baseline_date : (base?.date ?? null),
    status: f.status,
    note: f.note.trim() || null,
  };
}

export function GoalEditPage() {
  const [isNew] = useRoute('/maal/ny');
  const [, params] = useRoute('/maal/:id/ret');
  const who = useGoalAthlete();
  const data = useProgressData();
  const search = useSearch();
  const existing = data?.goals.find((g) => g.uuid === params?.id);
  if (who.readOnly || !who.own)
    return (
      <Screen title="Mål" back={{ href: `/maal${who.query}`, label: 'Mål' }}>
        <Muted>Kun {who.name} kan oprette og rette mål. Som træner kan du bede Claude foreslå en ændring, som {who.name} så godkender.</Muted>
      </Screen>
    );
  if (!data) return <Screen title="Mål">{<Muted>Henter …</Muted>}</Screen>;
  if (!isNew && !existing)
    return (
      <Screen title="Mål" back={{ href: '/maal', label: 'Mål' }}>
        <Muted>Målet findes ikke (måske slettet).</Muted>
      </Screen>
    );
  return <GoalForm key={existing?.uuid ?? 'ny'} existing={existing} data={data} preset={presetFrom(new URLSearchParams(search).get('metrik'), data)} />;
}

/** Fra "Sæt mål" i Fremgang (?metrik=km_uge, topsaet_kg:hip-thrust …): metrik og titel er valgt; tal og dato er brugerens. */
function presetFrom(key: string | null, data: ProgressData): Form | null {
  const parsed = key ? parseMetricKey(key) : null;
  if (!parsed) return null;
  const { def, param } = parsed;
  const kind = def.goalKinds.find((k) => k !== 'proces');
  if (!kind) return null;
  const exercise = def.param === 'exercise' ? data.plan?.exercises.find((e) => e.id === param) : undefined;
  if (def.param === 'exercise' && !exercise) return null;
  return { ...emptyForm(kind), metric: def.key, param: param != null ? String(param) : '', title: exercise ? `${exercise.name}: ${def.name.toLowerCase()}` : def.name };
}

function GoalForm({ existing, data, preset }: { existing?: Goal; data: ProgressData; preset: Form | null }) {
  const [, navigate] = useLocation();
  const { active, profile } = usePlan();
  const [form, setForm] = useState<Form>(() => (existing ? fromGoal(existing) : (preset ?? emptyForm())));
  const children = data.goals.filter((g) => g.parent_uuid === existing?.uuid && existing);
  const parent = existing?.parent_uuid ? data.goals.find((g) => g.uuid === existing.parent_uuid) : undefined;
  const [proc, setProc] = useState<Form>(() => emptyForm('proces'));
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const exercises = active?.plan.exercises ?? [];
  const monitors = profile?.monitors.filter((m) => m.active) ?? [];
  const tests = profile?.mobilityTests.filter((t) => t.active) ?? [];
  const mobilityUnit = (id: number) => tests.find((t) => t.id === id)?.unit ?? null;
  const needsProcess = form.kind !== 'proces' && form.metric === 'none' && form.status === 'aktiv' && !children.some((c) => c.status === 'aktiv' && !c.deleted_at);

  async function save() {
    const main = toDraft(form, existing, data, mobilityUnit, existing?.parent_uuid ?? null);
    const problems: string[] = [];
    if (!main.title) problems.push('Giv målet en titel');
    if (!main.target_date) problems.push('Vælg en måldato');
    if (form.metric === '') problems.push(form.kind === 'proces' || parent ? 'Vælg en metrik' : 'Vælg en metrik, eller "Intet tal"');
    if (form.metric && form.metric !== 'none' && !main.metric_key) problems.push(`Vælg ${{ exercise: 'øvelse', monitor: 'monitor', mobilityTest: 'test' }[metricDef(form.metric)?.param ?? 'exercise']}`);
    if (form.metric && main.metric_key && main.target_value === null) problems.push(`Skriv målværdien som ${inputHint(main.metric_key).placeholder}`);
    let child: GoalDraft | null = null;
    if (needsProcess) {
      child = toDraft({ ...proc, kind: 'proces', priority: form.priority, target_date: form.target_date, status: 'aktiv', title: proc.title.trim() || `${metricDef(proc.metric)?.name ?? 'Procesmål'} for ${form.title.trim()}` }, undefined, data, mobilityUnit, 'pending');
      if (!proc.metric) problems.push('Vælg procesmålets metrik');
      else if (child.metric_key && child.target_value === null) problems.push('Skriv procesmålets grænse');
    }
    if (!problems.length) {
      problems.push(...draftProblems(main, child ? [{ status: 'aktiv' }] : children.filter((c) => !c.deleted_at)));
      if (child) problems.push(...draftProblems({ ...child, parent_uuid: '00000000-0000-4000-8000-000000000001' }, []).map((p) => `Procesmål: ${p}`));
    }
    setErrors([...new Set(problems)]);
    if (problems.length) return;
    setBusy(true);
    try {
      // Hovedmålet først, så procesmålet kan pege på det; begge går i samme udbakke-skub.
      const [saved] = await saveGoals([main]);
      if (child) await saveGoals([{ ...child, parent_uuid: saved.uuid }]);
      navigate(`/maal/${saved.uuid}`);
    } catch (e) {
      setErrors([(e as Error).message]);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!existing || !confirm(`Slet "${existing.title}" med dets procesmål og milepæle? Det forsvinder også fra kalenderen. Vil du bare stoppe målet, så sæt status til droppet.`)) return;
    await deleteGoal(existing.uuid);
    navigate('/maal');
  }

  return (
    <Screen title={existing ? 'Ret mål' : 'Nyt mål'} back={{ href: existing ? `/maal/${existing.parent_uuid ?? existing.uuid}` : '/maal', label: existing ? 'Mål' : 'Mål' }}>
      <div className="space-y-4">
        {parent && <Muted>Procesmål for {parent.title}.</Muted>}
        <TextField label="Titel" value={form.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} placeholder="Fx 10 km under 50 min" />
        {!parent && (
          <Select label="Type" value={form.kind} onChange={(e) => set({ kind: e.target.value as GoalKind, metric: '', param: '', direction: null, target: '', tolerance: '' })}>
            {GOAL_KINDS.map((k) => (
              <option key={k} value={k}>
                {GOAL_KIND_LABEL[k]}
              </option>
            ))}
          </Select>
        )}
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Måldato" type="date" value={form.target_date} onChange={(e) => set({ target_date: e.target.value })} />
          <div className="flex flex-col gap-1.5">
            <span className="text-footnote text-ink-2">Prioritet</span>
            <Segmented label="Prioritet" value={form.priority} onChange={(v) => set({ priority: v })} options={PRIORITIES.map((p) => ({ value: p, label: p }))} />
          </div>
        </div>
        {existing && (
          <Select label="Status" value={form.status} onChange={(e) => set({ status: e.target.value as GoalStatus })}>
            {GOAL_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        )}

        <Group title="Kriterium" small description={form.kind === 'proces' ? 'Et procesmål har altid et tal.' : 'Hvad måles målet på? Uden tal viser et procesmål fremdriften.'}>
          <Card className="space-y-4">
            <CriterionFields data={data} form={form} set={set} allowNone={form.kind !== 'proces' && !parent} exercises={exercises} monitors={monitors} tests={tests} />
          </Card>
        </Group>

        {needsProcess && (
          <Group title="Procesmål" small description="Et mål uden tal skal have et procesmål, fx at smerten er grøn i 85 % af sessionerne.">
            <Card className="space-y-4">
              <TextField label="Titel (valgfri)" value={proc.title} maxLength={120} onChange={(e) => setProc((p) => ({ ...p, title: e.target.value }))} placeholder={`${metricDef(proc.metric)?.name ?? 'Procesmål'} for ${form.title || 'målet'}`} />
              <CriterionFields data={data} form={proc} set={(patch) => setProc((p) => ({ ...p, ...patch }))} allowNone={false} exercises={exercises} monitors={monitors} tests={tests} kindOverride="proces" />
            </Card>
          </Group>
        )}

        <TextArea label="Note (valgfri)" value={form.note} maxLength={2000} onChange={(e) => set({ note: e.target.value })} />
        {errors.map((e) => (
          <ErrorText key={e}>{e}</ErrorText>
        ))}
        <PrimaryButton onClick={() => void save()} disabled={busy}>
          {busy ? 'Gemmer …' : 'Gem mål'}
        </PrimaryButton>
        {existing && (
          <div className="text-center">
            <TextButton danger onClick={() => void remove()}>
              Slet mål
            </TextButton>
          </div>
        )}
        <p className="px-1 text-footnote text-ink-2">Datoer og tal kommer kun fra dig. Intet gættes.</p>
      </div>
    </Screen>
  );
}

function CriterionFields({
  data,
  form,
  set,
  allowNone,
  exercises,
  monitors,
  tests,
  kindOverride,
}: {
  data: ProgressData;
  form: Form;
  set: (patch: Partial<Form>) => void;
  allowNone: boolean;
  exercises: { id: string; name: string }[];
  monitors: { id: number; label: string }[];
  tests: { id: number; name: string }[];
  kindOverride?: GoalKind;
}) {
  const kind = kindOverride ?? form.kind;
  const options = metricsFor(kind, data.usesCoros);
  const def: MetricDef | undefined = form.metric && form.metric !== 'none' ? metricDef(form.metric) : undefined;
  const key = def ? (def.param ? (form.param ? metricKey(def.key, def.param === 'exercise' ? form.param : Number(form.param)) : null) : def.key) : null;
  const hint = key ? inputHint(key) : null;
  const now = key ? latestValue(data, key, data.today) : null;
  const neutral = def?.better === 'neutral';
  const fixedDirection = def && !neutral ? defaultDirection(def) : null;
  const direction = form.direction ?? fixedDirection;
  return (
    <>
      <Select label="Metrik" value={form.metric} onChange={(e) => set({ metric: e.target.value, param: kind === 'styrke' ? form.param : '', direction: null, target: '', tolerance: '' })}>
        {!form.metric && <option value="">Vælg metrik</option>}
        {allowNone && <option value="none">Intet tal (et procesmål viser fremdriften)</option>}
        {options.map((m) => (
          <option key={m.key} value={m.key}>
            {m.name}
          </option>
        ))}
      </Select>
      {(def?.param === 'exercise' || (kind === 'styrke' && !kindOverride)) && (
        <Select label="Øvelse" value={form.param} onChange={(e) => set({ param: e.target.value })}>
          <option value="">Vælg øvelse</option>
          {exercises.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </Select>
      )}
      {def?.param === 'monitor' && (
        <Select label="Monitor" value={form.param} onChange={(e) => set({ param: e.target.value })}>
          <option value="">Vælg monitor</option>
          {monitors.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </Select>
      )}
      {def?.param === 'mobilityTest' && (
        <Select label="Test" value={form.param} onChange={(e) => set({ param: e.target.value })}>
          <option value="">Vælg test</option>
          {tests.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
      )}
      {def && (
        <>
          {neutral ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-footnote text-ink-2">Retning</span>
              <Segmented label="Retning" value={direction ?? 'min'} onChange={(v) => set({ direction: v })} options={(['min', 'max', 'hold'] as const).map((d) => ({ value: d, label: DIRECTION_LABEL[d] }))} />
              {!form.direction && <p className="text-footnote text-ink-2">Vælg retning: {def.name} har ingen retning af sig selv.</p>}
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <span className="text-footnote text-ink-2">Retning</span>
              <Segmented label="Retning" value={direction ?? 'max'} onChange={(v) => set({ direction: v })} options={([fixedDirection!, 'hold'] as const).map((d) => ({ value: d, label: DIRECTION_LABEL[d] }))} />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <TextField
              label={`Målværdi${hint?.hint ? ` (${hint.hint})` : ''}`}
              inputMode={hint?.inputMode}
              placeholder={hint?.placeholder}
              value={form.target}
              onChange={(e) => set({ target: e.target.value })}
            />
            {direction === 'hold' && <TextField label="Tolerance (±)" inputMode={hint?.inputMode} placeholder={def.format === 'tid' ? '1:00' : '1'} value={form.tolerance} onChange={(e) => set({ tolerance: e.target.value })} />}
          </div>
          {key && (
            <p className="num text-footnote font-medium">
              {now ? `${WEEKLY_LABEL[def.key] ?? 'Seneste'}: ${formatMetric(key, now.value)}${now.detail && def.param === 'exercise' ? ` (${now.detail})` : ''}, ${dayLabel(now.date)}` : 'Ingen målinger endnu.'}
            </p>
          )}
          {def.stored && <p className="text-footnote text-ink-2">Kilde: {def.from}. Den seneste værdi i dag bliver baseline.</p>}
          {!def.stored && <p className="text-footnote text-ink-2">{def.from}.</p>}
        </>
      )}
      {kind === 'vægt' && <p className="text-footnote text-ink-2">Vægtmål følger 7-dages snittet, ikke enkeltvejninger. Hold-mål bruger et interval (fx 80 ± 1 kg).</p>}
    </>
  );
}
