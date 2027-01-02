// Claudes forslag til mål og milepæle (foreslaa_maal). Som planforslagene bliver de aldrig aktive af sig selv: kun
// approveGoalProposal (kaldt fra appen af atleten selv) ændrer noget. Målforslag og planforslag er uafhængige: et
// godkendt målforslag gør ingen planforslag forældede, og omvendt.
//
// Et forslag prøvekøres ved oprettelse (samme regler som ved godkendelse) og gemmes med de udfyldte værdier
// (retning, baseline), så diffen atleten ser, er præcis det der gemmes. Flere forslag kan vente samtidig; rører et
// forslag et mål eller en milepæl, der er ændret siden, bliver det 'forældet' i stedet for at overskrive ændringen.
import { z } from 'zod';
import { dayLabel, MILESTONE_EMOJI, MILESTONE_KIND_LABEL, type Goal, type GoalMilestone, type GoalProposal, type GoalProposalStatus } from '../../../shared/goals';
import { GoalOp, GoalProposalInput, goalProblems, GoalRecord, MilestoneRecord } from '../../../shared/goals.schema';
import { defaultDirection, parseMetricKey } from '../../../shared/metrics';
import { criterionText, latestValue, type ProgressData } from '../../../shared/progress';
import { listMobilityTests } from '../athletes';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { findActivePlan } from '../plan';
import { loadProgressData } from './data';
import { checkMetricParams, listGoals, listMilestones } from './records';

interface ProposalRow {
  uuid: string;
  athlete_id: number;
  created_at: string;
  summary: string;
  rationale: string;
  ops_json: string;
  base_json: string;
  diff_json: string;
  status: GoalProposalStatus;
  decided_at: string | null;
}

const toProposal = (r: ProposalRow): GoalProposal => ({
  id: r.uuid,
  createdAt: r.created_at,
  summary: r.summary,
  rationale: r.rationale,
  status: r.status,
  decidedAt: r.decided_at,
  diff: JSON.parse(r.diff_json) as string[],
});

// ─── Prøvekørsel ────────────────────────────────────────────────────────────

interface DryRun {
  /** Operationerne med de udfyldte værdier (retning, baseline), som de gemmes og godkendes. */
  ops: GoalOp[];
  diff: string[];
  /** updated_at for hvert eksisterende mål og hver milepæl forslaget rører. */
  base: Record<string, string>;
  goals: Goal[];
  milestones: GoalMilestone[];
}

const PRIORITY = { A: 'A', B: 'B', C: 'C' } as const;

/**
 * Anvender operationerne på atletens nuværende mål og milepæle i hukommelsen og tjekker resultatet. Kaster
 * ValidationError med operationens nummer ved første fejl. `now` bruges som tidsstempel på de ændrede poster.
 */
async function dryRun(db: D1Database, athleteId: number, ops: GoalOp[], today: string, now: string): Promise<DryRun> {
  const goals = new Map((await listGoals(db, athleteId)).map((g) => [g.uuid, { ...g }]));
  const milestones = new Map((await listMilestones(db, athleteId)).map((m) => [m.uuid, { ...m }]));
  const touchedGoals = new Set<string>();
  const touchedMilestones = new Set<string>();
  const base: Record<string, string> = {};
  const refs = new Map<string, string>();
  const diff: string[] = [];
  const resolved: GoalOp[] = [];
  const active = await findActivePlan(db, athleteId);
  const tests = new Map((await listMobilityTests(db, athleteId)).map((t) => [t.id, t]));
  let data: ProgressData | null = null;
  const progressData = async () => (data ??= await loadProgressData(db, athleteId, today));

  for (const [i, op] of ops.entries()) {
    const fail = (message: string): never => {
      throw new ValidationError(`ops[${i}] (${op.op}): ${message}`);
    };
    const goalOf = (id: string) => goals.get(id) ?? fail(`Målet ${id} findes ikke`);
    const milestoneOf = (id: string) => milestones.get(id) ?? fail(`Milepælen ${id} findes ikke`);
    const remember = (uuid: string, updatedAt: string) => {
      // Kun eksisterende poster, og med updated_at fra før forslaget rørte dem første gang.
      if (!(uuid in base) && !touchedGoals.has(uuid) && !touchedMilestones.has(uuid)) base[uuid] = updatedAt;
    };
    /** Enhed, retning og baseline for en metrik på et mål (de dele Claude kan udelade). */
    const criterion = async (metricKey: string, retning: Goal['direction'] | undefined, baseline: { vaerdi: number; dato: string } | null | undefined) => {
      const m = parseMetricKey(metricKey)!;
      await checkMetricParams(db, athleteId, [metricKey]).catch((e: Error) => fail(e.message));
      const direction = retning ?? defaultDirection(m.def) ?? fail(`${m.def.name} har ingen bedre retning: angiv retning (min, max eller hold)`);
      const unit = m.def.param === 'mobilityTest' ? (tests.get(m.param as number)?.unit ?? '') : m.def.unit;
      let b = baseline ?? null;
      if (baseline === undefined) {
        const latest = latestValue(await progressData(), metricKey, today);
        b = latest ? { vaerdi: latest.value, dato: latest.date } : null;
      }
      return { direction, unit, baseline: b };
    };
    const check = (g: Goal) => {
      const problems = goalProblems(g);
      if (problems.length) fail(problems.join('; '));
      const parsed = GoalRecord.safeParse(g);
      if (!parsed.success) fail(parsed.error.issues.map((x) => x.message).join('; '));
    };
    const describe = (g: Goal) => (g.metric_key && g.direction && g.target_value != null ? ` · ${criterionText(g.metric_key, g.direction, g.target_value, g.target_tolerance, g.unit ?? undefined)}` : ' · uden tal');

    switch (op.op) {
      case 'opret_maal': {
        const parentUuid = op.parentId ? goalOf(op.parentId).uuid : op.parentRef ? refs.get(op.parentRef)! : null;
        if (op.exerciseId && !active?.plan.exercises.some((e) => e.id === op.exerciseId))
          fail(`Øvelsen ${op.exerciseId} er ikke i den aktive plan. Brug et exerciseId fra list_ovelser`);
        const c = op.metricKey ? await criterion(op.metricKey, op.retning, op.baseline) : null;
        const g: Goal = {
          uuid: crypto.randomUUID(),
          title: op.titel,
          kind: op.type,
          exercise_id: op.exerciseId ?? null,
          parent_uuid: parentUuid,
          priority: op.prioritet,
          target_date: op.dato,
          metric_key: op.metricKey ?? null,
          target_value: op.maal ?? null,
          target_tolerance: op.tolerance ?? null,
          unit: c?.unit ?? null,
          direction: c?.direction ?? null,
          baseline_value: c?.baseline?.vaerdi ?? null,
          baseline_date: c?.baseline?.dato ?? null,
          status: 'aktiv',
          note: op.note ?? null,
          source: 'claude',
          created_at: now,
          updated_at: now,
          deleted_at: null,
        };
        check(g);
        goals.set(g.uuid, g);
        touchedGoals.add(g.uuid);
        if (op.ref) refs.set(op.ref, g.uuid);
        resolved.push({ ...op, ...(c && { retning: c.direction, ...(c.baseline && { baseline: c.baseline }) }) });
        const parent = parentUuid ? ` for ${goals.get(parentUuid)!.title}` : '';
        diff.push(`Nyt ${op.type === 'proces' ? 'procesmål' : 'mål'}${parent}: ${g.title} · ${dayLabel(g.target_date)} · ${PRIORITY[g.priority]}${describe(g)}`);
        break;
      }
      case 'ret_maal': {
        const g = goalOf(op.goalId);
        remember(g.uuid, g.updated_at);
        const before = { ...g };
        const next: Goal = { ...g, updated_at: now, source: 'claude' };
        if (op.titel !== undefined) next.title = op.titel;
        if (op.prioritet !== undefined) next.priority = op.prioritet;
        if (op.dato !== undefined) next.target_date = op.dato;
        if (op.note !== undefined) next.note = op.note;
        const out: GoalOp = { ...op };
        if (op.metricKey === null) Object.assign(next, { metric_key: null, target_value: null, direction: null, target_tolerance: null, unit: null, baseline_value: null, baseline_date: null });
        else {
          if (op.metricKey !== undefined && op.metricKey !== g.metric_key) {
            const c = await criterion(op.metricKey, op.retning ?? undefined, op.baseline);
            Object.assign(next, { metric_key: op.metricKey, direction: c.direction, unit: c.unit, baseline_value: c.baseline?.vaerdi ?? null, baseline_date: c.baseline?.dato ?? null });
            Object.assign(out, { retning: c.direction, baseline: c.baseline });
          } else {
            if (op.retning !== undefined) next.direction = op.retning;
            if (op.baseline !== undefined) Object.assign(next, { baseline_value: op.baseline?.vaerdi ?? null, baseline_date: op.baseline?.dato ?? null });
          }
          if (op.maal !== undefined) next.target_value = op.maal;
          if (op.tolerance !== undefined) next.target_tolerance = op.tolerance;
          // Et skift væk fra hold fjerner tolerancen, når Claude ikke selv har sat den.
          if (next.direction !== 'hold' && op.tolerance === undefined) next.target_tolerance = null;
        }
        check(next);
        goals.set(g.uuid, next);
        touchedGoals.add(g.uuid);
        resolved.push(out);
        const changes: string[] = [];
        if (before.title !== next.title) changes.push(`titel "${before.title}" → "${next.title}"`);
        if (before.target_date !== next.target_date) changes.push(`dato ${dayLabel(before.target_date)} → ${dayLabel(next.target_date)}`);
        if (before.priority !== next.priority) changes.push(`prioritet ${before.priority} → ${next.priority}`);
        if (describe(before) !== describe(next)) changes.push(`kriterium ${describe(before).slice(3)} → ${describe(next).slice(3)}`);
        if (before.baseline_value !== next.baseline_value && next.metric_key) changes.push('ny baseline');
        if (before.note !== next.note) changes.push(next.note ? 'ny note' : 'note fjernet');
        diff.push(`${before.title}: ${changes.length ? changes.join(', ') : 'ingen ændring'}`);
        break;
      }
      case 'saet_status': {
        const g = goalOf(op.goalId);
        remember(g.uuid, g.updated_at);
        const next: Goal = { ...g, status: op.status, updated_at: now, source: 'claude', ...(op.note !== undefined && { note: op.note }) };
        goals.set(g.uuid, next);
        touchedGoals.add(g.uuid);
        resolved.push(op);
        diff.push(`${g.title}: status ${g.status} → ${op.status}${op.note ? ` (${op.note})` : ''}`);
        break;
      }
      case 'opret_milepael': {
        const goalUuid = op.goalId ? goalOf(op.goalId).uuid : op.goalRef ? refs.get(op.goalRef)! : null;
        const m: GoalMilestone = {
          uuid: crypto.randomUUID(),
          goal_uuid: goalUuid,
          date: op.dato,
          end_date: op.slutdato ?? null,
          kind: op.type,
          title: op.titel,
          criteria: op.kriterie ?? null,
          outcome: null,
          decided_at: null,
          source: 'claude',
          created_at: now,
          updated_at: now,
          deleted_at: null,
        };
        const parsed = MilestoneRecord.safeParse(m);
        if (!parsed.success) fail(parsed.error.issues.map((x) => x.message).join('; '));
        milestones.set(m.uuid, m);
        touchedMilestones.add(m.uuid);
        resolved.push(op);
        const when = m.end_date ? `${dayLabel(m.date, false)} – ${dayLabel(m.end_date, false)}` : dayLabel(m.date, false);
        diff.push(`Ny milepæl: ${MILESTONE_EMOJI[m.kind]} ${MILESTONE_KIND_LABEL[m.kind]} · ${when} · ${m.title}${goalUuid ? ` (${goals.get(goalUuid)!.title})` : ''}`);
        break;
      }
      case 'ret_milepael': {
        const m = milestoneOf(op.milestoneId);
        remember(m.uuid, m.updated_at);
        const next: GoalMilestone = {
          ...m,
          updated_at: now,
          source: 'claude',
          ...(op.dato !== undefined && { date: op.dato }),
          ...(op.slutdato !== undefined && { end_date: op.slutdato }),
          ...(op.titel !== undefined && { title: op.titel }),
          ...(op.kriterie !== undefined && { criteria: op.kriterie }),
          ...(op.udfald !== undefined && { outcome: op.udfald, decided_at: op.udfald ? now : null }),
        };
        const parsed = MilestoneRecord.safeParse(next);
        if (!parsed.success) fail(parsed.error.issues.map((x) => x.message).join('; '));
        milestones.set(m.uuid, next);
        touchedMilestones.add(m.uuid);
        resolved.push(op);
        const changes: string[] = [];
        if (m.date !== next.date || m.end_date !== next.end_date)
          changes.push(`dato ${dayLabel(m.date, false)}${m.end_date ? `–${dayLabel(m.end_date, false)}` : ''} → ${dayLabel(next.date, false)}${next.end_date ? `–${dayLabel(next.end_date, false)}` : ''}`);
        if (m.title !== next.title) changes.push(`titel "${m.title}" → "${next.title}"`);
        if (m.criteria !== next.criteria) changes.push('nyt kriterie');
        if (m.outcome !== next.outcome) changes.push(next.outcome ? `udfald: ${next.outcome}` : 'udfald fjernet');
        diff.push(`${MILESTONE_EMOJI[m.kind]} ${m.title}: ${changes.length ? changes.join(', ') : 'ingen ændring'}`);
        break;
      }
      case 'slet_milepael': {
        const m = milestoneOf(op.milestoneId);
        remember(m.uuid, m.updated_at);
        milestones.set(m.uuid, { ...m, deleted_at: now, updated_at: now, source: 'claude' });
        touchedMilestones.add(m.uuid);
        resolved.push(op);
        diff.push(`Slet milepæl: ${MILESTONE_EMOJI[m.kind]} ${m.title} · ${dayLabel(m.date, false)}`);
        break;
      }
    }
  }

  // Et aktivt mål uden tal skal have mindst ét procesmål, der viser fremdriften.
  const live = [...goals.values()].filter((g) => !g.deleted_at);
  for (const uuid of touchedGoals) {
    const g = goals.get(uuid)!;
    if (g.status === 'aktiv' && g.metric_key === null && !live.some((c) => c.parent_uuid === g.uuid && c.kind === 'proces' && c.status === 'aktiv'))
      throw new ValidationError(`"${g.title}" har intet tal: tilføj et procesmål i samme forslag (fx smertefri (grøn) i 85 % af sessionerne)`);
  }
  // Et procesmål der bliver droppet eller nået kan efterlade et mål uden tal uden procesmål.
  for (const uuid of touchedGoals) {
    const parent = goals.get(goals.get(uuid)!.parent_uuid ?? '');
    if (parent && parent.status === 'aktiv' && parent.metric_key === null && !live.some((c) => c.parent_uuid === parent.uuid && c.status === 'aktiv'))
      throw new ValidationError(`"${parent.title}" har intet tal og ville stå uden aktivt procesmål`);
  }

  return {
    ops: resolved,
    diff,
    base,
    goals: [...touchedGoals].map((u) => goals.get(u)!),
    milestones: [...touchedMilestones].map((u) => milestones.get(u)!),
  };
}

// ─── Oprettelse, liste, afgørelse ───────────────────────────────────────────

/** Gemmer et forslag som 'afventer' efter en prøvekørsel. Ændrer ingen mål. */
export async function createGoalProposal(db: D1Database, athleteId: number, raw: unknown, today: string, now = new Date().toISOString()): Promise<GoalProposal> {
  const input = GoalProposalInput.parse(raw);
  const run = await dryRun(db, athleteId, input.ops, today, now);
  const row: ProposalRow = {
    uuid: crypto.randomUUID(),
    athlete_id: athleteId,
    created_at: now,
    summary: input.summary,
    rationale: input.rationale,
    ops_json: JSON.stringify(run.ops),
    base_json: JSON.stringify(run.base),
    diff_json: JSON.stringify(run.diff),
    status: 'afventer',
    decided_at: null,
  };
  await db
    .prepare('INSERT INTO goal_proposals (uuid, athlete_id, created_at, summary, rationale, ops_json, base_json, diff_json, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(row.uuid, athleteId, now, row.summary, row.rationale, row.ops_json, row.base_json, row.diff_json, row.status)
    .run();
  return toProposal(row);
}

/** Om de mål og milepæle forslaget rører, stadig er som da det blev lavet. */
async function isCurrent(db: D1Database, athleteId: number, row: ProposalRow): Promise<boolean> {
  const base = JSON.parse(row.base_json) as Record<string, string>;
  const ids = Object.keys(base);
  if (!ids.length) return true;
  const [goals, milestones] = await Promise.all([listGoals(db, athleteId, { includeDeleted: true }), listMilestones(db, athleteId, { includeDeleted: true })]);
  const now = new Map<string, { updated_at: string; deleted_at: string | null }>([...goals, ...milestones].map((r) => [r.uuid, r]));
  return ids.every((id) => now.get(id)?.updated_at === base[id] && !now.get(id)?.deleted_at);
}

/** Markerer ventende målforslag, hvis mål eller milepæle er ændret siden, som forældede. Rører ikke planforslag. */
async function expireStale(db: D1Database, athleteId: number, now = new Date().toISOString()) {
  const { results } = await db.prepare("SELECT * FROM goal_proposals WHERE athlete_id = ? AND status = 'afventer'").bind(athleteId).all<ProposalRow>();
  for (const r of results)
    if (!(await isCurrent(db, athleteId, r)))
      await db.prepare("UPDATE goal_proposals SET status = 'forældet', decided_at = ? WHERE uuid = ? AND athlete_id = ? AND status = 'afventer'").bind(now, r.uuid, athleteId).run();
}

export async function listGoalProposals(db: D1Database, athleteId: number, opts: { status?: GoalProposalStatus; limit?: number } = {}): Promise<GoalProposal[]> {
  await expireStale(db, athleteId);
  const { results } = await db
    .prepare(`SELECT * FROM goal_proposals WHERE athlete_id = ? ${opts.status ? 'AND status = ?' : ''} ORDER BY created_at DESC LIMIT ?`)
    .bind(athleteId, ...(opts.status ? [opts.status] : []), opts.limit ?? 50)
    .all<ProposalRow>();
  return results.map(toProposal);
}

async function getRow(db: D1Database, athleteId: number, id: string): Promise<ProposalRow> {
  const row = await db.prepare('SELECT * FROM goal_proposals WHERE athlete_id = ? AND uuid = ?').bind(athleteId, id).first<ProposalRow>();
  if (!row) throw new NotFoundError('Forslaget findes ikke');
  return row;
}

export async function getGoalProposal(db: D1Database, athleteId: number, id: string): Promise<GoalProposal> {
  await expireStale(db, athleteId);
  return toProposal(await getRow(db, athleteId, id));
}

const GOAL_COLS = Object.keys(GoalRecord.shape);
const MILESTONE_COLS = Object.keys(MilestoneRecord.shape);

function upsert(db: D1Database, table: 'goals' | 'goal_milestones', cols: string[], athleteId: number, row: Record<string, unknown>, now: string) {
  const updates = cols.filter((c) => c !== 'uuid' && c !== 'created_at').map((c) => `${c} = excluded.${c}`);
  return db
    .prepare(
      `INSERT INTO ${table} (${cols.join(', ')}, athlete_id, server_updated_at) VALUES (${cols.map(() => '?').join(', ')}, ?, ?) ` +
        `ON CONFLICT (uuid) DO UPDATE SET ${updates.join(', ')}, server_updated_at = excluded.server_updated_at WHERE ${table}.athlete_id = excluded.athlete_id`,
    )
    .bind(...cols.map((c) => row[c] ?? null), athleteId, now);
}

/**
 * Godkender et ventende forslag: operationerne køres igen mod de nuværende mål og gemmes i én batch (source =
 * 'claude'). Er et af de berørte mål eller milepæle ændret siden, bliver forslaget forældet i stedet.
 */
export async function approveGoalProposal(db: D1Database, athleteId: number, id: string, today: string, now = new Date().toISOString()): Promise<GoalProposal> {
  const row = await getRow(db, athleteId, id);
  if (row.status !== 'afventer') throw new ConflictError(`Forslaget er allerede ${row.status}`);
  if (!(await isCurrent(db, athleteId, row))) {
    await db.prepare("UPDATE goal_proposals SET status = 'forældet', decided_at = ? WHERE uuid = ? AND athlete_id = ?").bind(now, id, athleteId).run();
    throw new ConflictError('Et mål eller en milepæl i forslaget er ændret, siden det blev lavet. Det er markeret som forældet');
  }
  const ops = z.array(GoalOp).parse(JSON.parse(row.ops_json));
  const run = await dryRun(db, athleteId, ops, today, now);
  await db.batch([
    ...run.goals.map((g) => upsert(db, 'goals', GOAL_COLS, athleteId, g as unknown as Record<string, unknown>, now)),
    ...run.milestones.map((m) => upsert(db, 'goal_milestones', MILESTONE_COLS, athleteId, m as unknown as Record<string, unknown>, now)),
    db.prepare("UPDATE goal_proposals SET status = 'godkendt', decided_at = ? WHERE uuid = ? AND athlete_id = ? AND status = 'afventer'").bind(now, id, athleteId),
  ]);
  return toProposal(await getRow(db, athleteId, id));
}

export async function rejectGoalProposal(db: D1Database, athleteId: number, id: string, now = new Date().toISOString()): Promise<GoalProposal> {
  const row = await getRow(db, athleteId, id);
  if (row.status !== 'afventer') throw new ConflictError(`Forslaget er allerede ${row.status}`);
  await db.prepare("UPDATE goal_proposals SET status = 'afvist', decided_at = ? WHERE uuid = ? AND athlete_id = ? AND status = 'afventer'").bind(now, id, athleteId).run();
  return toProposal(await getRow(db, athleteId, id));
}
