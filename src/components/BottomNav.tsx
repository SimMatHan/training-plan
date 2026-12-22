import { useLocation } from 'wouter';
import { TabBar } from '../ui/TabBar';
import { DESTINATIONS } from './navigation';

/** I dag, Uge, Mål, Kalender, Historik. Indstillinger ligger bag avataren øverst. */
export function BottomNav() {
  const [location] = useLocation();
  return <TabBar tabs={DESTINATIONS.map(({ href, label, icon, match }) => ({ href, label, icon, active: match(location) }))} />;
}
