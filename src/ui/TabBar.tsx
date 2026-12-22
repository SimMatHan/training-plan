import type { Icon } from '@phosphor-icons/react';
import { Link } from 'wouter';
import { useFixedBottom } from '../lib/viewport';

export interface Tab {
  href: string;
  label: string;
  icon: Icon;
  active: boolean;
}

/** 4–5 faner, gennemsigtig med blur, hårfin topkant, safe-area i bunden. Aktiv = fyldt og rød. */
export function TabBar({ tabs }: { tabs: Tab[] }) {
  const { shift, ref } = useFixedBottom();
  return (
    <nav ref={ref} aria-label="Hovedmenu" className="pb-safe blur-chrome fixed inset-x-0 bottom-0 z-20 border-t-[0.5px] border-separator" style={shift ? { translate: `0 ${shift}px` } : undefined}>
      <ul className="mx-auto flex max-w-xl">
        {tabs.map(({ href, label, icon: Glyph, active }) => (
          <li key={label} className="flex-1">
            <Link
              href={href}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-[50px] flex-col items-center justify-center gap-0.5 pt-1.5 pb-1 text-tab transition-transform duration-150 ease-ios active:scale-[.94] ${active ? 'text-brand-ink' : 'text-ink-2'}`}
            >
              {/* Aktiv: fyldt ikon og farve, så fanen kan kendes uden farvesyn. */}
              <Glyph size={26} weight={active ? 'fill' : 'regular'} className={active ? 'text-brand-red' : ''} aria-hidden="true" />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
