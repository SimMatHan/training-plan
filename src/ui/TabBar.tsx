import type { Icon } from '@phosphor-icons/react';
import { Link } from 'wouter';
import { useFixedBottom } from '../lib/viewport';

export interface Tab {
  href: string;
  label: string;
  icon: Icon;
  active: boolean;
}

/**
 * Svævende glaspille i bunden: 64 px høj, 16 px fra siderne. Markøren glider til den valgte fane, som også har fyldt ikon
 * og rød tekst. Den yderste ramme når helt ned til skærmens bund, fordi useFixedBottom måler på den.
 */
export function TabBar({ tabs }: { tabs: Tab[] }) {
  const { shift, ref } = useFixedBottom();
  const index = tabs.findIndex((t) => t.active);
  return (
    <nav ref={ref} aria-label="Hovedmenu" className="pb-pill pointer-events-none fixed inset-x-0 bottom-0 z-20 px-4" style={shift ? { translate: `0 ${shift}px` } : undefined}>
      <ul className="glass-bar pointer-events-auto relative mx-auto flex h-16 max-w-md rounded-full p-[5px]">
        <li aria-hidden="true" className="pointer-events-none absolute inset-[5px]">
          <span
            className={`block h-full rounded-full bg-marker transition-[transform,opacity] duration-[240ms] ease-ios ${index < 0 ? 'opacity-0' : ''}`}
            style={{ width: `${100 / tabs.length}%`, transform: `translateX(${Math.max(0, index) * 100}%)` }}
          />
        </li>
        {tabs.map(({ href, label, icon: Glyph, active }) => (
          <li key={label} className="relative min-w-0 flex-1">
            <Link
              href={href}
              aria-current={active ? 'page' : undefined}
              className={`flex h-full flex-col items-center justify-center gap-[3px] rounded-full text-tab transition-transform duration-100 ease-ios active:scale-[.97] ${active ? 'font-semibold text-brand-ink' : 'text-ink-2'}`}
            >
              {/* Aktiv: fyldt ikon og farve, så fanen kan kendes uden farvesyn. */}
              <Glyph size={24} weight={active ? 'fill' : 'regular'} className={active ? 'text-brand-red' : ''} aria-hidden="true" />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
