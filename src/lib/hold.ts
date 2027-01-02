/**
 * Holder et element `top` px fra skærmens top, mens indhold over det stadig læses ind og skubber til siden. Slipper efter
 * et sekund, eller så snart brugeren selv ruller. Safari har ikke `overflow-anchor`.
 */
export function holdAt(el: HTMLElement, top: number): () => void {
  const align = () => {
    const off = el.getBoundingClientRect().top - top;
    if (Math.abs(off) > 1) scrollBy(0, off);
  };
  const observer = new ResizeObserver(align);
  const stop = () => {
    observer.disconnect();
    clearTimeout(timer);
    for (const type of EVENTS) removeEventListener(type, stop);
  };
  const timer = setTimeout(stop, 1000);
  for (const type of EVENTS) addEventListener(type, stop, { passive: true });
  align();
  observer.observe(document.body);
  return stop;
}

const EVENTS = ['pointerdown', 'wheel', 'keydown'] as const;
