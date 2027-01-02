import { useEffect, useId, useRef, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { TextButton } from './Button';

/** Så langt ned (andel af arkets højde) skal det trækkes, før det lukker. Et hurtigt svirp lukker også. */
const CLOSE_AT = 0.3;
const FLICK = 0.6; // px pr. ms

/**
 * Telefon: bundark i glas med håndtag, glider op (240 ms ease-out) og følger fingeren, når man trækker i toppen. Computer:
 * dialog midt på skærmen. Bygget på <dialog>: fokus fanges i arket, Escape og tryk på baggrunden lukker, og fokus vender
 * tilbage bagefter. Ligger i <body>, så ingen glasflade omkring knappen ændrer, hvad arket er fastgjort til.
 */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const drag = useDragToClose(ref, onClose);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.style.cssText = '';
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);

  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="pb-safe glass-sheet animate-sheet-or-dialog fixed inset-x-0 top-auto bottom-0 m-0 max-h-[88dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-hero p-0 text-ink backdrop:bg-scrim lg:inset-0 lg:m-auto lg:h-fit lg:max-h-[min(86dvh,860px)] lg:max-w-[560px] lg:rounded-hero"
    >
      {open && (
        <div className="mx-auto max-w-xl px-4 pb-6 lg:px-6">
          <div {...drag} className="-mx-4 mb-4 touch-none px-4 pt-2 lg:-mx-6 lg:touch-auto lg:px-6 lg:pt-5">
            <div aria-hidden="true" className="mx-auto mb-2 h-[5px] w-9 rounded-full bg-ink-3/60 lg:hidden" />
            <div className="flex items-center justify-between gap-3">
              <h2 id={titleId} className="text-title">
                {title}
              </h2>
              <TextButton onClick={onClose}>Luk</TextButton>
            </div>
          </div>
          {children}
        </div>
      )}
    </dialog>,
    document.body,
  );
}

/** Træk i arkets top. Kan gribes igen midt i tilbagespringet; "Luk" og Escape gør det samme uden træk. */
function useDragToClose(ref: { current: HTMLDialogElement | null }, onClose: () => void) {
  const from = useRef<{ y: number; at: number } | null>(null);
  // Hvert nyt greb gør en igangværende lukning ugyldig.
  const grip = useRef(0);

  const settle = (d: HTMLDialogElement, close: boolean) => {
    if (close && matchMedia('(prefers-reduced-motion: reduce)').matches) return onClose();
    d.style.transition = 'transform 200ms var(--ease)';
    d.style.transform = close ? 'translateY(100%)' : '';
    if (!close) return;
    const mine = ++grip.current;
    const finish = () => {
      if (grip.current !== mine) return;
      grip.current++;
      onClose();
    };
    d.addEventListener('transitionend', finish, { once: true });
    setTimeout(finish, 260);
  };
  const end = (e: PointerEvent, cancelled: boolean) => {
    const d = ref.current;
    const start = from.current;
    from.current = null;
    if (!d || !start) return;
    const dy = e.clientY - start.y;
    const speed = dy / Math.max(1, e.timeStamp - start.at);
    settle(d, !cancelled && (dy > d.offsetHeight * CLOSE_AT || (dy > 24 && speed > FLICK)));
  };

  return {
    onPointerDown(e: PointerEvent) {
      const d = ref.current;
      if (!d || e.pointerType === 'mouse' || (e.target as Element).closest('button, a')) return;
      grip.current++;
      const now = new DOMMatrixReadOnly(getComputedStyle(d).transform).m42;
      d.style.animation = 'none';
      d.style.transition = 'none';
      d.style.transform = now ? `translateY(${now}px)` : '';
      from.current = { y: e.clientY - now, at: e.timeStamp };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: PointerEvent) {
      const d = ref.current;
      if (d && from.current) d.style.transform = `translateY(${Math.max(0, e.clientY - from.current.y)}px)`;
    },
    onPointerUp: (e: PointerEvent) => end(e, false),
    onPointerCancel: (e: PointerEvent) => end(e, true),
  };
}
