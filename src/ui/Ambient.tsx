import type { Tone } from '../logic/today';

/** `stage`: styrkens farve samlet bag figuren i logningen. */
type Layer = Tone | 'stage';

const LAYER: Record<Layer, string> = {
  strength: 'ambient-strength',
  stage: 'ambient-stage',
  run: 'ambient-run',
  mobility: 'ambient-mobility',
  rest: 'ambient-rest',
  pain: 'ambient-pain',
};

/**
 * Baggrundslaget bag hele siden: to bløde farveflader (rene CSS-gradienter fra tokens.css), som glasset har noget at
 * sløre. Det står stille, også når siden ruller. `inline`: fylder sin nærmeste positionerede forælder (kun /dev/ui).
 */
export function Ambient({ tone, inline = false, own = false }: { tone: Layer; inline?: boolean; /** Sidens egen farve i stedet for dagens: dækker laget bagved. */ own?: boolean }) {
  return <div aria-hidden="true" data-tone={tone} className={`pointer-events-none -z-10 ${inline ? 'absolute inset-0' : 'fixed inset-y-0 right-0 left-[var(--nav-w)]'} ${LAYER[tone]} ${own ? 'bg-bg' : ''}`} />;
}
