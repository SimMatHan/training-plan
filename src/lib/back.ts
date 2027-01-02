/** Tilbage-linket i en sides top. */
export interface Back {
  href: string;
  label: string;
}

const LABELS: [prefix: string, label: string][] = [
  ['/uge', 'Plan'],
  ['/kalender', 'Plan'],
  ['/log', 'Log'],
  ['/maal', 'Mål'],
  ['/historik', 'Historik'],
  ['/dag', 'Dagen'],
  ['/datakilder', 'Datakilder'],
  ['/indstillinger', 'Indstillinger'],
];

/** Et sikkert internt "tilbage"-link fra ?tilbage=, ellers `fallback`. */
export function backFrom(search: URLSearchParams, fallback: Back): Back {
  const href = search.get('tilbage');
  if (!href?.startsWith('/') || href.startsWith('//') || href.includes('\\')) return fallback;
  return { href, label: href === '/' ? 'I dag' : (LABELS.find(([p]) => href.startsWith(p))?.[1] ?? 'Forrige side') };
}

/** `path` med "tilbage hertil". */
export const withBack = (path: string, here: string) => `${path}${path.includes('?') ? '&' : '?'}tilbage=${encodeURIComponent(here)}`;
