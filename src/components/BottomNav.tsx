import { CalendarBlank, CalendarDots, ChartLineUp, Lightning, Target } from '@phosphor-icons/react';
import { useLocation } from 'wouter';
import { TabBar } from '../ui/TabBar';

/** I dag, Uge, Mål, Kalender, Historik. Indstillinger ligger bag avataren øverst. */
export function BottomNav() {
  const [location] = useLocation();
  const today = location === '/' || ['/session', '/ankel', '/mobilitet', '/forslag'].some((p) => location.startsWith(p));
  return (
    <TabBar
      tabs={[
        { href: '/', label: 'I dag', icon: Lightning, active: today },
        { href: '/uge', label: 'Uge', icon: CalendarDots, active: location.startsWith('/uge') },
        { href: '/maal', label: 'Mål', icon: Target, active: location.startsWith('/maal') },
        { href: '/kalender', label: 'Kalender', icon: CalendarBlank, active: location.startsWith('/kalender') || location.startsWith('/dag') },
        { href: '/historik', label: 'Historik', icon: ChartLineUp, active: location.startsWith('/historik') },
      ]}
    />
  );
}
