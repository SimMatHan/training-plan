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

/** Desktop-layout (Mål: tidslinje og detalje side om side). */
export const useDesktop = () => useMediaQuery('(min-width: 1024px)');
