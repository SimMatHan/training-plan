import type { ReactNode } from 'react';
import type { Back } from '../lib/back';
import { LargeTitle, pageWidth } from './LargeTitle';

/** Fælles skærmlayout: stor titel øverst, plads til fanebjælken nederst. */
export function Screen({
  title,
  subtitle,
  accessory,
  back,
  tabbar = true,
  wide = false,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  accessory?: ReactNode;
  back?: Back;
  /** Fanebjælken vises (plads i bunden). */
  tabbar?: boolean;
  /** Bred på tablet og computer: sider med flere spalter, kalender og dashboard. Ellers en læsebredde på 672 px. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <main className={`pt-safe lg:pt-4 lg:pb-16 ${pageWidth(wide)} ${tabbar ? 'pb-tabbar' : 'pb-12'}`}>
      <LargeTitle title={title} subtitle={subtitle} accessory={accessory} back={back} wide={wide} />
      {children}
    </main>
  );
}

/**
 * Hovedspalte og sidespalte på brede skærme (≥1280 px); under hinanden ellers, hovedspalten først.
 * Sidespalten er til det, der støtter siden: status, forslag, noter og resten af ugen.
 */
export function Columns({ main, aside, asideLabel }: { main: ReactNode; aside: ReactNode; asideLabel: string }) {
  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start xl:gap-8">
      <div className="min-w-0">{main}</div>
      <aside aria-label={asideLabel} className="min-w-0">
        {aside}
      </aside>
    </div>
  );
}

/** Rolig infotekst (tom tilstand, "Henter …"). */
export function Muted({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <p className={`text-secondary text-ink-2 ${className}`}>{children}</p>;
}

/** Fejltekst med nok kontrast. */
export function ErrorText({ children, className = '' }: { children?: ReactNode; className?: string }) {
  if (!children) return null;
  return (
    <p role="alert" className={`text-secondary text-danger ${className}`}>
      {children}
    </p>
  );
}
