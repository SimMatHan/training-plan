import type { Tone } from '../logic/today';

const LAYER: Record<Tone, string> = {
  strength: 'ambient-strength',
  run: 'ambient-run',
  mobility: 'ambient-mobility',
  rest: 'ambient-rest',
  pain: 'ambient-pain',
};

/**
 * Baggrundslaget bag hele siden: to bløde farveflader (rene CSS-gradienter fra tokens.css), som glasset har noget at
 * sløre. Det står stille, også når siden ruller. `inline`: fylder sin nærmeste positionerede forælder (kun /dev/ui).
 */
export function Ambient({ tone, inline = false }: { tone: Tone; inline?: boolean }) {
  return <div aria-hidden="true" data-tone={tone} className={`pointer-events-none -z-10 ${inline ? 'absolute inset-0' : 'fixed inset-y-0 right-0 left-[var(--nav-w)]'} ${LAYER[tone]}`} />;
}
