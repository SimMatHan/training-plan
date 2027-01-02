// Fra kort til detalje: titlen i den række, man trykkede på, bliver til sidens titel (View Transitions, hvor de findes).
// Browseren klarer resten af skiftet som en kort overblænding. Uden støtte skifter siden bare, og intet venter på animationen.
import { flushSync } from 'react-dom';
import type { AroundNavHandler } from 'wouter';

let pressed: { link: HTMLAnchorElement; at: number } | null = null;

/** Husker det link, der lige er trykket på. iPhone giver ikke links fokus ved et tryk, så det kan ikke læses bagefter. */
if (typeof document !== 'undefined')
  document.addEventListener('click', (e) => (pressed = e.target instanceof Element && e.target.closest('a') ? { link: e.target.closest('a')!, at: e.timeStamp } : null), true);

const NAME = 'titel';
const clean = (s: string | null | undefined) => (s ?? '').replace(/\u00ad/g, '').trim();

/** Kun tryk på et kort eller en række med `data-title`, og tilbage-knappen. Faner og knapper skifter med det samme. */
export const aroundNav: AroundNavHandler = (navigate, to, options) => {
  const link = pressed && performance.now() - pressed.at < 500 ? pressed.link : null;
  pressed = null;
  const title = link?.querySelector<HTMLElement>('[data-title]');
  if ((!title && !link?.hasAttribute('data-back')) || typeof document.startViewTransition !== 'function') return navigate(to, options);

  const text = clean(title?.textContent);
  if (title) title.style.viewTransitionName = NAME;
  let heading: HTMLElement | null = null;
  const t = document.startViewTransition(() => {
    if (title) title.style.viewTransitionName = '';
    flushSync(() => navigate(to, options));
    // Kun når det er den samme tekst; ellers ville to forskellige ord glide ind over hinanden.
    heading = document.querySelector('h1');
    if (title && heading && clean(heading.textContent) === text) heading.style.viewTransitionName = NAME;
  });
  // Afbrudt af et nyt tryk eller en skjult fane: siden er skiftet alligevel.
  t.ready.catch(() => undefined);
  t.finished.catch(() => undefined).finally(() => heading && (heading.style.viewTransitionName = ''));
};
