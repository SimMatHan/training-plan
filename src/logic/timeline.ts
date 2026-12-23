// Månedsnavnene på tidslinjen i Mål.
import { addDays, daysBetween } from '../../shared/progress';

export const MONTHS = ['januar', 'februar', 'marts', 'april', 'maj', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'december'];

/**
 * Månedsnavnene over ugerne. Et navn vises kun, når måneden har plads til det i den smalleste visning (ca. 3,4 px pr.
 * dag), så en måned, der kun lige er med i kanten, ikke skrives oven i den næste. Årstallet står ved den første måned
 * med plads og ved januar.
 */
export function monthLabels(from: string, to: string): { start: string; label: string }[] {
  const starts: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (d === from || d.endsWith('-01')) starts.push(d);
  const out: { start: string; label: string }[] = [];
  let year = true;
  starts.forEach((start, i) => {
    // Den sidste måned må gå lidt ud i kortets kant.
    const days = i + 1 < starts.length ? daysBetween(start, starts[i + 1]) : daysBetween(start, to) + 1 + 4;
    const fits = (label: string) => label.length * 2.2 + 1 <= days;
    const name = MONTHS[Number(start.slice(5, 7)) - 1];
    const withYear = `${name} ${start.slice(0, 4)}`;
    if (start.slice(5, 7) === '01') year = true;
    if (year && fits(withYear)) {
      out.push({ start, label: withYear });
      year = false;
    } else if (fits(name)) out.push({ start, label: name });
  });
  return out;
}
