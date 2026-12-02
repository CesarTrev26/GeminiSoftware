// Carousels use native horizontal scroll-snap, so touch swiping works without
// any script. This module adds the arrow buttons and the dot indicators using
// event delegation, which means cards injected later need no extra wiring for
// clicks: only `syncCarousels()` to attach the dot tracking.

function slideIndex(track: HTMLElement): number {
  return track.clientWidth ? Math.round(track.scrollLeft / track.clientWidth) : 0;
}

function goTo(track: HTMLElement, index: number) {
  const count = track.children.length;
  const next = ((index % count) + count) % count;
  track.scrollTo({ left: next * track.clientWidth, behavior: 'smooth' });
}

document.addEventListener('click', (event) => {
  const target = event.target as HTMLElement;
  const control = target.closest<HTMLElement>('[data-carousel-prev], [data-carousel-next], [data-carousel-dot]');
  if (!control) return;
  const track = control.closest('[data-carousel]')?.querySelector<HTMLElement>('[data-carousel-track]');
  if (!track) return;
  event.preventDefault();
  if (control.hasAttribute('data-carousel-prev')) goTo(track, slideIndex(track) - 1);
  else if (control.hasAttribute('data-carousel-next')) goTo(track, slideIndex(track) + 1);
  else goTo(track, Number(control.dataset.carouselDot));
});

/** Keep the dots in sync with the scroll position. Safe to call repeatedly. */
export function syncCarousels(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('[data-carousel]').forEach((carousel) => {
    if (carousel.dataset.bound) return;
    carousel.dataset.bound = '1';
    const track = carousel.querySelector<HTMLElement>('[data-carousel-track]');
    const dots = carousel.querySelectorAll<HTMLElement>('[data-carousel-dot]');
    if (!track || dots.length === 0) return;
    let ticking = false;
    track.addEventListener(
      'scroll',
      () => {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(() => {
          ticking = false;
          const active = slideIndex(track);
          dots.forEach((dot, i) => dot.classList.toggle('is-active', i === active));
        });
      },
      { passive: true },
    );
  });
}
syncCarousels();
