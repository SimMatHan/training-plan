// Skemaer for mål, milepæle, målinger og Claudes målforslag. Bruges af services, API og MCP.
// Alt fra MCP er utroværdigt: hvert felt har en grænse, og reglerne for et gyldigt mål står ét sted (goalProblems),
// så de gælder ens for en række fra appen, et nyt mål fra et forslag og et mål efter en ændring.
import { z } from 'zod';
import { DIRECTIONS, GOAL_KINDS, GOAL_PROPOSAL_STATUSES, GOAL_SOURCES, GOAL_STATUSES, MILESTONE_KINDS, PRIORITIES, type Direction, type GoalKind } from './goals';
import { parseMetricKey, SNAPSHOT_SOURCES } from './metrics';
import { IsoDate, Slug } from './plan.schema';
import { IsoTimestamp } from './records.schema';

export const GoalKindSchema = z.enum(GOAL_KINDS);
export const PrioritySchema = z.enum(PRIORITIES);
export const GoalStatusSchema = z.enum(GOAL_STATUSES);
export const DirectionSchema = z.enum(DIRECTIONS);
export const MilestoneKindSchema = z.enum(MILESTONE_KINDS);
export const GoalSourceSchema = z.enum(GOAL_SOURCES);
export const GoalProposalStatusSchema = z.enum(GOAL_PROPOSAL_STATUSES);

/** En nøgle fra metrikregistret (shared/metrics.ts), evt. med parameter: "e1rm:hip-thrust". */
export const MetricKey = z
  .string()
  .max(100)
  .refine((k) => parseMetricKey(k) !== null, 'Ukendt metrik. Brug list_metrikker');

const Title = z.string().trim().min(1).max(120);
const LongText = (max: number) => z.string().trim().max(max);
const Num = z.number().finite().min(-1e6).max(1e6);

// ─── Regler for et gyldigt mål ──────────────────────────────────────────────

const GOAL_NOUN: Record<GoalKind, string> = {
  styrke: 'styrkemål',
  løb: 'løbsmål',
  vægt: 'vægtmål',
  mobilitet: 'mobilitetsmål',
  proces: 'procesmål',
  andet: 'mål',
};

export interface GoalFields {
  kind: GoalKind;
  exercise_id: string | null;
  parent_uuid: string | null;
  metric_key: string | null;
  target_value: number | null;
  target_tolerance: number | null;
  direction: Direction | null;
  unit: string | null;
  baseline_value: number | null;
  baseline_date: string | null;
  target_date: string;
}

/**
 * Det der skal passe sammen i ét mål. Tom liste = gyldigt. Regler der kræver andre rækker (exerciseId findes i
 * planen, et mål uden tal har et procesmål, forælderen findes) tjekkes i services.
 */
export function goalProblems(g: GoalFields): string[] {
  const p: string[] = [];
  const hasMetric = g.metric_key !== null;
  if (hasMetric !== (g.target_value !== null)) p.push('Et kriterium kræver både metrik og målværdi');
  if (hasMetric !== (g.direction !== null)) p.push('Et kriterium kræver en retning (min, max eller hold)');
  if ((g.direction === 'hold') !== (g.target_tolerance !== null)) p.push('Et hold-mål kræver en tolerance (fx 80 ± 1 kg), og kun hold-mål har en');
  if ((g.kind === 'styrke') !== (g.exercise_id !== null)) p.push('Et styrkemål er altid bundet til én øvelse (exerciseId), og kun styrkemål har en');
  if (g.parent_uuid !== null && g.kind !== 'proces') p.push('Kun procesmål kan høre til et andet mål');
  if (g.kind === 'proces' && !hasMetric) p.push('Et procesmål skal have en metrik, fx smerte_groen_andel:<monitorId> eller gennemfoert_andel');
  if ((g.baseline_value === null) !== (g.baseline_date === null)) p.push('Baseline kræver både værdi og dato');
  if (g.baseline_date !== null && g.baseline_date > g.target_date) p.push('Baseline ligger efter måldatoen');
  if (g.metric_key !== null) {
    const m = parseMetricKey(g.metric_key);
    if (!m) p.push(`Ukendt metrik: ${g.metric_key}`);
    else {
      if (g.kind !== 'andet' && !m.def.goalKinds.includes(g.kind)) p.push(`${m.def.name} kan ikke være kriterium for et ${GOAL_NOUN[g.kind]}`);
      if (m.def.param === 'exercise' && m.param !== g.exercise_id) p.push(`Metrikken gælder ${m.param}, men målet gælder øvelsen ${g.exercise_id}`);
      if (g.unit !== null && m.def.param !== 'mobilityTest' && g.unit !== m.def.unit) p.push(`Enheden for ${m.def.name} er ${m.def.unit}, ikke ${g.unit}`);
      if (g.direction !== null && g.direction !== 'hold' && m.def.better !== 'neutral') {
        const expected = m.def.better === 'lavere' ? 'min' : 'max';
        if (g.direction !== expected) p.push(`${m.def.name}: ${m.def.better === 'lavere' ? 'lavere' : 'højere'} er bedre, så retningen er ${expected}`);
      }
    }
  }
  return p;
}

const refineGoal = (g: GoalFields, ctx: z.RefinementCtx) => {
  for (const message of goalProblems(g)) ctx.addIssue({ code: 'custom', message });
};

// ─── Poster (D1-rækker; sync-felter som logtabellerne) ──────────────────────

const SyncFields = {
  uuid: z.uuid(),
  created_at: IsoTimestamp,
  updated_at: IsoTimestamp,
  deleted_at: IsoTimestamp.nullable().default(null),
};

export const GoalRecord = z
  .object({
    ...SyncFields,
    title: Title,
    kind: GoalKindSchema,
    exercise_id: Slug.max(80).nullable(),
    parent_uuid: z.uuid().nullable().default(null),
    priority: PrioritySchema,
    target_date: IsoDate,
    metric_key: MetricKey.nullable(),
    target_value: Num.nullable(),
    target_tolerance: z.number().positive().max(1000).nullable().default(null),
    unit: z.string().trim().max(20).nullable(),
    direction: DirectionSchema.nullable(),
    baseline_value: Num.nullable().default(null),
    baseline_date: IsoDate.nullable().default(null),
    status: GoalStatusSchema,
    note: LongText(2000).nullable().default(null),
    source: GoalSourceSchema,
  })
  .superRefine(refineGoal);
export type GoalRecord = z.infer<typeof GoalRecord>;

export const MilestoneRecord = z
  .object({
    ...SyncFields,
    goal_uuid: z.uuid().nullable(),
    date: IsoDate,
    end_date: IsoDate.nullable().default(null),
    kind: MilestoneKindSchema,
    title: Title,
    criteria: LongText(1000).nullable().default(null),
    outcome: LongText(1000).nullable().default(null),
    decided_at: IsoTimestamp.nullable().default(null),
    source: GoalSourceSchema,
  })
  .refine((m) => m.end_date === null || m.end_date >= m.date, 'Slutdatoen ligger før startdatoen');
export type MilestoneRecord = z.infer<typeof MilestoneRecord>;

/** En gemt måling. Kun metrikker der gemmes (shared/metrics.ts), inden for metrikkens interval. */
export const SnapshotRecord = z
  .object({
    ...SyncFields,
    date: IsoDate,
    metric_key: z.string().max(100),
    value: z.number().finite(),
    unit: z.string().max(20),
    source: z.enum(SNAPSHOT_SOURCES),
    meta_json: z.string().max(2000).nullable().default(null),
  })
  .superRefine((s, ctx) => {
    const problem = snapshotProblem({ metricKey: s.metric_key, value: s.value, unit: s.unit });
    if (problem) ctx.addIssue({ code: 'custom', message: problem });
  });
export type SnapshotRecord = z.infer<typeof SnapshotRecord>;

// ─── gem_coros_data ─────────────────────────────────────────────────────────

export const MAX_COROS_ROWS = 500;
export const MAX_COROS_BYTES = 100_000;

/** Én måling fra COROS. Valideres række for række, så én forkert række ikke afviser resten. */
export const CorosRow = z.object({
  date: IsoDate,
  metricKey: z.string().max(100),
  value: z.number().finite(),
  unit: z.string().trim().max(20),
  meta: z.record(z.string().max(40), z.union([z.string().max(200), z.number().finite(), z.boolean(), z.null()])).optional(),
});
export type CorosRow = z.infer<typeof CorosRow>;

/** Hele kaldet: højst 500 rækker. Rækkerne selv tjekkes enkeltvis med CorosRow og snapshotProblem. */
export const CorosInput = z.object({ maalinger: z.array(z.unknown()).min(1).max(MAX_COROS_ROWS) });

/** Hvorfor en måling ikke kan gemmes, eller null. `today` afviser datoer i fremtiden. */
export function snapshotProblem(row: { metricKey: string; value: number; unit: string; date?: string }, today?: string): string | null {
  const m = parseMetricKey(row.metricKey);
  if (!m) return `Ukendt metrik: ${row.metricKey}. Brug list_metrikker`;
  if (!m.def.stored) return `${row.metricKey} beregnes af Træningsnav og kan ikke gemmes`;
  if (row.unit !== m.def.unit) return `Enheden for ${row.metricKey} er ${m.def.unit}, ikke ${row.unit}`;
  const [lo, hi] = m.def.range!;
  if (row.value < lo || row.value > hi) return `${row.value} ${m.def.unit} ligger uden for det mulige for ${m.def.name} (${lo}–${hi})`;
  if (today && row.date && row.date > today) return `${row.date} ligger i fremtiden`;
  return null;
}

// ─── foreslaa_maal ──────────────────────────────────────────────────────────

export const MAX_GOAL_OPS = 50;
export const MAX_GOAL_OPS_BYTES = 20_000;

/** Lokal reference til et mål eller en milepæl, der oprettes i samme forslag, fx "prag". */
const Ref = Slug.max(40);
const Baseline = z.object({ vaerdi: Num, dato: IsoDate });

/** Kriteriet for et mål. Udelades for et mål uden tal (som så skal have et procesmål). */
const Criterion = {
  metricKey: MetricKey.optional().describe('Nøgle fra list_metrikker, fx "prognose_halvmaraton_sek" eller "e1rm:<exerciseId>"'),
  maal: Num.optional().describe('Målværdien i metrikkens enhed (tider i sekunder)'),
  retning: DirectionSchema.optional().describe('min: ned på/under, max: op på/over, hold: inden for maal ± tolerance. Standard ud fra metrikken'),
  tolerance: z.number().positive().max(1000).optional().describe('Kun hold-mål: tilladt afvigelse, fx 1 for 80 ± 1 kg'),
  baseline: Baseline.optional().describe('Udgangspunktet. Udeladt: seneste værdi før målet blev oprettet'),
};

export const GoalOp = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('opret_maal'),
    ref: Ref.optional().describe('Reference som milepæle i samme forslag kan bruge (goalRef)'),
    titel: Title,
    type: GoalKindSchema,
    exerciseId: Slug.max(80).optional().describe('Kun styrkemål: øvelsen fra planen (list_ovelser)'),
    parentId: z.uuid().optional().describe('Kun procesmål: det eksisterende mål det hører til'),
    parentRef: Ref.optional().describe('Kun procesmål: et mål oprettet i samme forslag'),
    prioritet: PrioritySchema,
    dato: IsoDate,
    ...Criterion,
    note: LongText(2000).optional(),
  }),
  z.object({
    op: z.literal('ret_maal'),
    goalId: z.uuid(),
    titel: Title.optional(),
    prioritet: PrioritySchema.optional(),
    dato: IsoDate.optional(),
    metricKey: MetricKey.nullable().optional(),
    maal: Num.nullable().optional(),
    retning: DirectionSchema.nullable().optional(),
    tolerance: z.number().positive().max(1000).nullable().optional(),
    baseline: Baseline.nullable().optional(),
    note: LongText(2000).nullable().optional(),
  }),
  z.object({
    op: z.literal('saet_status'),
    goalId: z.uuid(),
    status: GoalStatusSchema,
    note: LongText(2000).optional(),
  }),
  z.object({
    op: z.literal('opret_milepael'),
    goalId: z.uuid().optional().describe('Eksisterende mål. Udelad både goalId og goalRef for en milepæl der gælder alle mål (fx en blokering)'),
    goalRef: Ref.optional().describe('Et mål oprettet i samme forslag (opret_maal.ref)'),
    type: MilestoneKindSchema,
    dato: IsoDate,
    slutdato: IsoDate.optional().describe('Sidste dag for en flerdages milepæl, fx en skiuge'),
    titel: Title,
    kriterie: LongText(1000).optional().describe('Hvad der skal afgøres eller måles'),
  }),
  z.object({
    op: z.literal('ret_milepael'),
    milestoneId: z.uuid(),
    dato: IsoDate.optional(),
    slutdato: IsoDate.nullable().optional(),
    titel: Title.optional(),
    kriterie: LongText(1000).nullable().optional(),
    udfald: LongText(1000).nullable().optional().describe('Hvad der blev besluttet eller målt'),
  }),
  z.object({ op: z.literal('slet_milepael'), milestoneId: z.uuid() }),
]);
export type GoalOp = z.infer<typeof GoalOp>;

const byteLength = (s: string) => new TextEncoder().encode(s).length;

/** Ét forslag: summary, rationale og 1–50 operationer på højst 20 KB. Referencer skal pege bagud i listen. */
export const GoalProposalInput = z
  .object({
    summary: z.string().trim().min(3).max(200),
    rationale: z.string().trim().min(1).max(4000),
    ops: z.array(GoalOp).min(1).max(MAX_GOAL_OPS),
  })
  .superRefine(({ ops }, ctx) => {
    const issue = (message: string, path: (string | number)[] = ['ops']) => ctx.addIssue({ code: 'custom', message, path });
    if (byteLength(JSON.stringify(ops)) > MAX_GOAL_OPS_BYTES) issue(`ops er større end ${MAX_GOAL_OPS_BYTES / 1000} KB`);
    const refs = new Set<string>();
    ops.forEach((op, i) => {
      const at = ['ops', i];
      if (op.op === 'opret_maal') {
        if (op.parentRef && !refs.has(op.parentRef)) issue(`parentRef "${op.parentRef}" er ikke oprettet tidligere i forslaget`, at);
        if (op.parentId && op.parentRef) issue('Angiv parentId eller parentRef, ikke begge', at);
        if (op.ref) {
          if (refs.has(op.ref)) issue(`ref "${op.ref}" bruges to gange`, at);
          refs.add(op.ref);
        }
      }
      if (op.op === 'opret_milepael') {
        if (op.goalId && op.goalRef) issue('Angiv goalId eller goalRef, ikke begge', at);
        if (op.goalRef && !refs.has(op.goalRef)) issue(`goalRef "${op.goalRef}" er ikke oprettet tidligere i forslaget`, at);
        if (op.slutdato && op.slutdato < op.dato) issue('slutdato ligger før dato', at);
      }
    });
  });
export type GoalProposalInput = z.infer<typeof GoalProposalInput>;
