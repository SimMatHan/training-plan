import { CalendarBlank, CalendarDots, ChartLineUp, Lightning, Target, type Icon } from '@phosphor-icons/react';

export interface Destination {
  href: string;
  label: string;
  icon: Icon;
  /** Stier, der hører under fanen (ud over dens egen). */
  match: (path: string) => boolean;
}

const under = (...prefixes: string[]) => (path: string) => prefixes.some((p) => path.startsWith(p));

/** Appens fem hovedsider. Fanebjælken på telefonen og sidemenuen på computeren viser de samme. */
export const DESTINATIONS: Destination[] = [
  { href: '/', label: 'I dag', icon: Lightning, match: (p) => p === '/' || under('/session', '/ankel', '/mobilitet', '/forslag')(p) },
  { href: '/uge', label: 'Uge', icon: CalendarDots, match: under('/uge') },
  { href: '/maal', label: 'Mål', icon: Target, match: under('/maal') },
  { href: '/kalender', label: 'Kalender', icon: CalendarBlank, match: under('/kalender', '/dag') },
  { href: '/historik', label: 'Historik', icon: ChartLineUp, match: under('/historik') },
];
