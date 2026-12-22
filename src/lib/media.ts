import { useEffect, useState } from 'react';

/** Om en media query passer nu (og følger med, når vinduet ændres). */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(query).matches);
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return;
    const m = matchMedia(query);
    const on = () => setMatches(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return matches;
}

/** Computer eller iPad på tværs: sidemenu i stedet for fanebjælke. Samme grænse som Tailwinds `lg` og --nav-w. */
export const useDesktop = () => useMediaQuery('(min-width: 1024px)');

/** Plads til to spalter ved siden af sidemenuen (liste og detalje, dashboard). Samme grænse som Tailwinds `xl`. */
export const useWide = () => useMediaQuery('(min-width: 1280px)');
