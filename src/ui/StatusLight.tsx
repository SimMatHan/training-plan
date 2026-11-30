import type { PainLight } from '../../shared/painRules';

const DOT: Record<PainLight, string> = {
  grøn: 'bg-status-green',
  gul: 'bg-status-yellow',
  rød: 'bg-status-red',
  afventer: 'border-2 border-ink-3',
  ukendt: 'border-2 border-dashed border-ink-3',
};

export const LIGHT_TEXT: Record<PainLight, string> = {
  grøn: 'Grøn',
  gul: 'Gul',
  rød: 'Rød',
  afventer: 'Afventer morgen',
  ukendt: 'Ukendt',
};

/** Forklaring som værktøjstip: hvorfor lyset ikke er afgjort. */
const LIGHT_HINT: Partial<Record<PainLight, string>> = {
  afventer: 'Morgenscoren mangler',
  ukendt: 'Scoren under træningen mangler',
};

/** Trafiklys: lille prik + tekst. Farven står aldrig alene; brand-gradienten bruges aldrig her. */
export function StatusLight({ light, compact = false, small = false, label = 'Smerte' }: { light: PainLight; compact?: boolean; small?: boolean; label?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-ink ${small ? 'text-footnote' : 'text-secondary'}`} title={`${label}: ${LIGHT_TEXT[light]}${LIGHT_HINT[light] ? ` (${LIGHT_HINT[light]!.toLowerCase()})` : ''}`}>
      <StatusDot light={light} />
      <span className={compact ? 'sr-only' : ''}>{compact ? `${label}: ${LIGHT_TEXT[light]}` : LIGHT_TEXT[light]}</span>
    </span>
  );
}

export function StatusDot({ light }: { light: PainLight }) {
  return <span aria-hidden="true" className={`inline-block size-2.5 shrink-0 rounded-full ${DOT[light]}`} />;
}
