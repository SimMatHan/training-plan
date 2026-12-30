import { CaretLeft } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'wouter';

export interface Back {
  href: string;
  label: string;
}

/**
 * Sidens bredde og luft i siden, ens for indholdet og topbaren. Telefon: én spalte. Tablet: bredere luft, og `wide` fylder
 * skærmen. Computer: læsebredde (672 px), eller 1176 px for sider med flere spalter.
 */
export const pageWidth = (wide: boolean) => `mx-auto px-4 md:px-6 lg:px-8 ${wide ? 'max-w-xl md:max-w-[1000px] lg:max-w-[1240px]' : 'max-w-xl md:max-w-[720px] lg:max-w-[736px]'}`;

function BackLink({ back }: { back: Back }) {
  return (
    <Link href={back.href} className="-ml-2 inline-flex min-h-11 items-center gap-0.5 rounded-lg pr-2 text-body text-ink transition-colors duration-150 hover:bg-fill">
      {/* Kun pilen i brand-rød: rød tekst har for lav kontrast på hvid. */}
      <CaretLeft size={22} weight="bold" className="text-brand-red" aria-hidden="true" />
      {back.label}
    </Link>
  );
}

/**
 * Stor titel (34/700) med valgfri undertitel. Når titlen er scrollet ud af syne, glider en
 * kompakt, gennemsigtig topbar med blur ind med titlen i 17/600.
 */
export function LargeTitle({ title, subtitle, accessory, back, wide = false }: { title: string; subtitle?: ReactNode; accessory?: ReactNode; back?: Back; wide?: boolean }) {
  const sentinel = useRef<HTMLHeadingElement>(null);
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setCompact(!e.isIntersecting && e.boundingClientRect.top < 0), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <>
      <div
        aria-hidden={!compact}
        // Blur kun når bjælken vises, og helt skjult ellers: Safari kan male backdrop-filter selv ved
        // opacity 0 og sløre det, der ligger under den usynlige bjælke.
        className={`pt-safe fixed top-0 right-0 left-[var(--nav-w)] z-30 border-b-[0.5px] border-separator transition-[opacity,visibility] duration-200 ease-ios ${compact ? 'blur-chrome visible opacity-100' : 'pointer-events-none invisible opacity-0'}`}
      >
        <div className={`relative flex h-11 items-center lg:h-13 ${pageWidth(wide)}`}>
          {back && compact && <BackLink back={back} />}
          <p className="pointer-events-none absolute inset-x-16 truncate text-center text-headline">{title}</p>
        </div>
      </div>
      {/* Kun en række over titlen, når der er et tilbage-link; ellers står tilbehøret (avatar,
          ugepile) på titlens linje som i Apples egne apps, så der ikke er luft til ingenting. */}
      <header className={back ? 'pt-1 pb-6' : 'pt-4 pb-6'}>
        {back && (
          <div className="flex min-h-11 items-center justify-between gap-3">
            <BackLink back={back} />
            {accessory && <div className="flex items-center gap-3">{accessory}</div>}
          </div>
        )}
        <div className="flex items-center justify-between gap-3">
          <h1 ref={sentinel} className="min-w-0 text-large-title break-words">
            {title}
          </h1>
          {!back && accessory && <div className="flex shrink-0 items-center gap-3">{accessory}</div>}
        </div>
        {subtitle && <p className="mt-0.5 text-secondary text-ink-2">{subtitle}</p>}
      </header>
    </>
  );
}
