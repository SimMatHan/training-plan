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

/** Rund glasknap. I topbaren (`bare`) uden egen flade: aldrig glas oven på glas. */
function BackLink({ back, bare = false }: { back: Back; bare?: boolean }) {
  return (
    <Link
      href={back.href}
      aria-label={`Tilbage til ${back.label}`}
      className={`grid size-11 shrink-0 place-items-center rounded-full text-ink transition-transform duration-100 ease-ios active:scale-[.97] ${bare ? '-ml-2' : 'glass-float'}`}
    >
      <CaretLeft size={20} weight="bold" aria-hidden="true" />
    </Link>
  );
}

/**
 * Stor titel (34/700) med valgfri undertitel. Når titlen er scrollet ud af syne, kommer en kompakt
 * topbar i glas frem med titlen i 17/600.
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
        className={`pt-safe fixed top-0 right-0 left-[var(--nav-w)] z-30 transition-[opacity,visibility] duration-200 ease-ios ${compact ? 'glass-bar visible opacity-100' : 'pointer-events-none invisible opacity-0'}`}
      >
        <div className={`relative flex h-11 items-center lg:h-13 ${pageWidth(wide)}`}>
          {back && compact && <BackLink back={back} bare />}
          <p className="pointer-events-none absolute inset-x-16 truncate text-center text-headline">{title}</p>
        </div>
      </div>
      {/* Kun en række over titlen, når der er et tilbage-link; ellers står tilbehøret (avatar,
          ugepile) på titlens linje som i Apples egne apps, så der ikke er luft til ingenting. */}
      <header className={back ? 'pt-5 pb-3' : 'pt-6 pb-3'}>
        {back && (
          <div className="mb-3.5 flex min-h-11 items-center justify-between gap-3">
            <BackLink back={back} />
            {accessory && <div className="flex items-center gap-3">{accessory}</div>}
          </div>
        )}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 ref={sentinel} className="text-large-title break-words">
              {title}
            </h1>
            {subtitle && <p className="text-secondary text-ink-2">{subtitle}</p>}
          </div>
          {!back && accessory && <div className="flex shrink-0 items-center gap-3">{accessory}</div>}
        </div>
      </header>
    </>
  );
}
