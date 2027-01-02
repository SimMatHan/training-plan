// Løbepasset som blokke, læst af planens tekst. Kun det, der står entydigt, bliver til en figur; ellers vises teksten.
import type { RunSession } from '../../shared/plan.schema';

export type BlockKind = 'rolig' | 'hurtig' | 'pause';

export interface RunStep {
  kind: BlockKind;
  title: string;
  detail?: string;
  /** "10 min", "800 m", "4 × 20 sek". */
  value: string;
}

export interface RunBlock {
  kind: BlockKind;
  seconds: number;
}

export interface RunOutline {
  steps: RunStep[];
  /** Blokkene i rækkefølge. Null, når mindst én varighed ikke står i teksten (fx gentagelser i meter). */
  blocks: RunBlock[] | null;
}

const num = (s: string) => Number(s.replace(',', '.'));
const MAIN = /^(\d{1,2})\s*[×x]\s*(\d+(?:,\d+)?)\s*(min|sek|m|km)$/;
const REST = /^(\d+(?:,\d+)?)\s*(min|sek)(?:\s+(jog|gang|pause))?$/;
/** "Alle kvalitetspas (T og I): 15 min rolig opvarmning + 4×20 sek strides før, 10 min roligt nedløb efter." Hele teksten skal passe. */
const WARMUP = /^(?:[^:]*:\s*)?(\d+) min rolig(?:t)? (?:opvarmning|løb)(?:\s*\+\s*(\d+)\s*[×x]\s*(\d+) sek strides)?(?: før)?(?:[,.]?\s*(?:og )?(\d+) min roligt? nedløb(?: efter)?)?\.?$/;

const seconds = (value: number, unit: string) => (unit === 'min' ? value * 60 : value);

/** Intervalpasset som trin og blokke. Null, når hovedsættet, pausen eller opvarmningen ikke kan læses helt. */
export function runOutline(session: Pick<RunSession, 'mainSet' | 'rest' | 'warmup' | 'targetPace'>): RunOutline | null {
  const main = MAIN.exec(session.mainSet?.trim() ?? '');
  if (!main) return null;
  const count = Number(main[1]);
  const rest = session.rest ? REST.exec(session.rest.trim()) : null;
  const warm = session.warmup ? WARMUP.exec(session.warmup.trim()) : null;
  if (count < 2 || (session.rest && !rest) || (session.warmup && !warm)) return null;

  const timed = main[3] === 'min' || main[3] === 'sek';
  const strides = warm?.[2] ? { count: Number(warm[2]), sec: Number(warm[3]) } : null;
  const steps: RunStep[] = [
    ...(warm ? [{ kind: 'rolig', title: 'Opvarmning', detail: 'Roligt', value: `${warm[1]} min` } as const] : []),
    ...(strides ? [{ kind: 'hurtig', title: 'Strides', value: `${strides.count} × ${strides.sec} sek` } as const] : []),
    { kind: 'hurtig', title: `${count} intervaller`, detail: session.targetPace ?? undefined, value: `${main[2]} ${main[3]}` },
    ...(rest ? [{ kind: 'pause', title: 'Pause imellem', detail: rest[3]?.replace(/^./, (c) => c.toUpperCase()), value: `${rest[1]} ${rest[2]}` } as const] : []),
    ...(warm?.[4] ? [{ kind: 'rolig', title: 'Nedløb', detail: 'Roligt', value: `${warm[4]} min` } as const] : []),
  ];
  if (!timed) return { steps, blocks: null };

  const work: RunBlock = { kind: 'hurtig', seconds: seconds(num(main[2]), main[3]) };
  const pause: RunBlock | null = rest && { kind: 'pause', seconds: seconds(num(rest[1]), rest[2]) };
  return {
    steps,
    blocks: [
      ...(warm ? [{ kind: 'rolig', seconds: Number(warm[1]) * 60 } as const] : []),
      ...(strides ? Array.from({ length: strides.count }, () => ({ kind: 'hurtig', seconds: strides.sec }) as const) : []),
      ...Array.from({ length: count }, (_, i) => (i && pause ? [pause, work] : [work])).flat(),
      ...(warm?.[4] ? [{ kind: 'rolig', seconds: Number(warm[4]) * 60 } as const] : []),
    ],
  };
}

/** Navnet på figuren til VoiceOver: "Opvarmning 15 min, strides 4 × 20 sek, 3 intervaller 10 min, …". */
export const outlineText = (o: RunOutline) => o.steps.map((s, i) => `${i ? s.title.replace(/^./, (c) => c.toLowerCase()) : s.title} ${s.value}`).join(', ');
