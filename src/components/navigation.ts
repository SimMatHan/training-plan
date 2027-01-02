import { CalendarBlank, ChartLineUp, Lightning, PlusCircle, Target, type Icon } from '@phosphor-icons/react';

export interface Destination {
  href: string;
  label: string;
  icon: Icon;
  /** Stier, der hører under fanen (ud over dens egen). */
  match: (path: string) => boolean;
  /** Andre ord, siden kan findes med i ⌘K. */
  keywords?: string[];
}

const under = (...prefixes: string[]) => (path: string) => prefixes.some((p) => path.startsWith(p));

/** Appens fem hovedsider. Fanebjælken på telefonen og sidemenuen på computeren viser de samme. */
export const DESTINATIONS: Destination[] = [
  { href: '/', label: 'I dag', icon: Lightning, match: (p) => p === '/' || under('/session', '/forslag')(p) },
  { href: '/uge', label: 'Plan', icon: CalendarBlank, match: under('/uge', '/kalender', '/dag'), keywords: ['uge', 'uger', 'kalender', 'måned'] },
  { href: '/log', label: 'Log', icon: PlusCircle, match: under('/log', '/mobilitet', '/ankel'), keywords: ['løb', 'padel', 'spinning', 'mobilitet', 'aktivitet', 'yoga', 'smerte', 'vægt'] },
  { href: '/maal', label: 'Mål', icon: Target, match: under('/maal') },
  { href: '/historik', label: 'Historik', icon: ChartLineUp, match: under('/historik') },
];
