// Mål, milepæle og målforslag: værdier, navne og typer. Uden zod, så frontenden kan importere dem
// (skemaerne står i goals.schema.ts). Holdes i sync med CHECK-constraints i migrations/0015_maal.sql.
import type { CorosConnection } from './coros';
import type { GoalKind } from './metrics';

export type { GoalKind };
export const GOAL_KINDS = ['styrke', 'løb', 'vægt', 'mobilitet', 'proces', 'andet'] as const satisfies readonly GoalKind[];

export const GOAL_KIND_LABEL: Record<GoalKind, string> = {
  styrke: 'Styrke',
  løb: 'Løb',
  vægt: 'Vægt',
  mobilitet: 'Mobilitet',
  proces: 'Procesmål',
  andet: 'Andet',
};

export const PRIORITIES = ['A', 'B', 'C'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const GOAL_STATUSES = ['aktiv', 'opnået', 'ikke nået', 'droppet', 'pauset'] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];
/** Afsluttede mål står under "Afsluttede" og forsvinder fra kalenderfeedet, når de er droppet. */
export const CLOSED_STATUSES: readonly GoalStatus[] = ['opnået', 'ikke nået', 'droppet'];

/** min: ned på/under målværdien. max: op på/over. hold: inden for målværdi ± tolerance. */
export const DIRECTIONS = ['min', 'max', 'hold'] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const MILESTONE_KINDS = ['checkpoint', 'test', 'løb', 'blokering', 'aftale'] as const;
export type MilestoneKind = (typeof MILESTONE_KINDS)[number];

export const MILESTONE_KIND_LABEL: Record<MilestoneKind, string> = {
  checkpoint: 'Checkpoint',
  test: 'Test',
  løb: 'Løb',
  blokering: 'Blokering',
  aftale: 'Aftale',
};

/** Mærket foran titlen i kalenderfeedet. */
export const MILESTONE_EMOJI: Record<MilestoneKind, string> = {
  checkpoint: '✅',
  test: '📏',
  løb: '🏁',
  blokering: '⛔',
  aftale: '📌',
};

export const GOAL_SOURCES = ['app', 'claude'] as const;
export type GoalSource = (typeof GOAL_SOURCES)[number];

export const GOAL_PROPOSAL_STATUSES = ['afventer', 'godkendt', 'afvist', 'forældet'] as const;
export type GoalProposalStatus = (typeof GOAL_PROPOSAL_STATUSES)[number];

/** Fremdrift ud fra en lineær tendens over de seneste 6 uger (mindst 4 målepunkter). */
export const PROGRESS_STATES = ['på sporet', 'tæt på', 'bagud', 'for lidt data', 'opnået'] as const;
export type ProgressState = (typeof PROGRESS_STATES)[number];

/** Et mål som det ligger i D1 (og i IndexedDB-cachen). */
export interface Goal {
  uuid: string;
  title: string;
  kind: GoalKind;
  exercise_id: string | null;
  parent_uuid: string | null;
  priority: Priority;
  target_date: string;
  metric_key: string | null;
  target_value: number | null;
  target_tolerance: number | null;
  unit: string | null;
  direction: Direction | null;
  baseline_value: number | null;
  baseline_date: string | null;
  status: GoalStatus;
  note: string | null;
  source: GoalSource;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface GoalMilestone {
  uuid: string;
  goal_uuid: string | null;
  date: string;
  end_date: string | null;
  kind: MilestoneKind;
  title: string;
  criteria: string | null;
  outcome: string | null;
  decided_at: string | null;
  source: GoalSource;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface MetricSnapshot {
  uuid: string;
  date: string;
  metric_key: string;
  value: number;
  unit: string;
  source: 'coros' | 'manuel' | 'coros_fit';
  meta_json: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

/** Et målforslag som API'et sender det til appen. */
export interface GoalProposal {
  id: string;
  createdAt: string;
  summary: string;
  rationale: string;
  status: GoalProposalStatus;
  decidedAt: string | null;
  /** Læsbar diff, fx "Nyt mål: Prag halvmaraton · 3. apr 2027 · A". */
  diff: string[];
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

/** "3. apr 2027" (eller "3. apr" uden år). Ens i Worker, MCP og app, uanset Intl-data. */
export function dayLabel(date: string, withYear = true): string {
  const [y, m, d] = date.split('-').map(Number);
  return `${d}. ${MONTHS[m - 1]}${withYear ? ` ${y}` : ''}`;
}

/** Indstillinger → COROS: seneste værdi pr. gemt metrik og kilde, og løb med en COROS-aktivitet. */
export interface CorosOverview {
  corosSenest: string | null;
  /** Seneste værdi pr. gemt metrik og kilde. */
  metrikker: { metricKey: string; dato: string; vaerdi: number; kilde: string }[];
  /** Løb med en COROS-aktivitet. */
  loebFraUret: { antal: number; senest: string | null };
  /** Den direkte forbindelse (kun fra API'et). */
  forbindelse?: CorosConnection;
}
