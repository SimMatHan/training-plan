import type { ReactNode } from 'react';
import { LargeTitle, type Back } from './LargeTitle';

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
  /** Bred på computer: sider med to spalter, kalender og dashboard. Ellers en læsebredde på 672 px. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <main className={`pt-safe mx-auto px-4 max-w-xl lg:px-8 lg:pt-4 lg:pb-16 ${wide ? 'lg:max-w-[1240px]' : 'lg:max-w-[736px]'} ${tabbar ? 'pb-tabbar' : 'pb-12'}`}>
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
