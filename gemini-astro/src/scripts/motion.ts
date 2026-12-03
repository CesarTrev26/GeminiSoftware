// Page-wide motion: smooth scrolling, scroll reveals, 3D tilt, 3D pieces that
// turn toward the pointer, scroll-linked CSS variables and number counters. No animation library: everything is
// IntersectionObserver + one requestAnimationFrame loop.
import Lenis from 'lenis';

declare global {
  interface Window {
    lenis?: Lenis;
    /** Lock or release page scrolling (used by the menu, search and chat). */
    lockScroll?: (locked: boolean) => void;
  }
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

/* ---------- Smooth scroll ---------- */
let lenis: Lenis | undefined;
if (!reducedMotion && finePointer) {
  lenis = new Lenis({
    duration: 1.1,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    anchors: { offset: -84 },
  });
  window.lenis = lenis;
}

let locks = 0;
window.lockScroll = (locked: boolean) => {
  locks = Math.max(0, locks + (locked ? 1 : -1));
  const on = locks > 0;
  document.documentElement.classList.toggle('scroll-locked', on);
  if (lenis) {
    if (on) lenis.stop();
    else lenis.start();
  }
};

/* ---------- Scroll-linked variables ----------
   [data-progress] elements get --p: 0 when their top reaches the bottom of the
   viewport, 1 when their bottom leaves the top. CSS does the rest. */
const progressEls = Array.from(document.querySelectorAll<HTMLElement>('[data-progress]'));
const visibleProgress = new Set<HTMLElement>();

function updateProgress() {
  const vh = window.innerHeight;
  visibleProgress.forEach((el) => {
    const rect = el.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (vh - rect.top) / (vh + rect.height)));
    el.style.setProperty('--p', p.toFixed(4));
  });
}

if (progressEls.length && !reducedMotion) {
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) visibleProgress.add(entry.target as HTMLElement);
        else visibleProgress.delete(entry.target as HTMLElement);
      });
      updateProgress();
    },
    { rootMargin: '10% 0px' },
  );
  progressEls.forEach((el) => io.observe(el));
}

/* ---------- Single frame loop ---------- */
let scrollDirty = true;
window.addEventListener('scroll', () => (scrollDirty = true), { passive: true });
window.addEventListener('resize', () => (scrollDirty = true), { passive: true });

function frame(time: number) {
  lenis?.raf(time);
  if (scrollDirty) {
    scrollDirty = false;
    if (visibleProgress.size) updateProgress();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ---------- Reveal on scroll ---------- */
const revealObserver =
  'IntersectionObserver' in window
    ? new IntersectionObserver(
        (entries, observer) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            entry.target.classList.add('is-in');
            observer.unobserve(entry.target);
          });
        },
        { threshold: 0.12, rootMargin: '0px 0px -6% 0px' },
      )
    : null;

/* ---------- 3D tilt ---------- */
function bindTilt(el: HTMLElement) {
  if (el.dataset.tiltBound) return;
  el.dataset.tiltBound = '1';
  const max = Number(el.dataset.tiltMax || 8);
  let rect: DOMRect | null = null;
  let raf = 0;

  el.addEventListener('pointerenter', () => {
    rect = el.getBoundingClientRect();
    el.classList.add('is-tilting');
  });
  el.addEventListener('pointermove', (event) => {
    if (!rect) rect = el.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      el.style.setProperty('--ry', `${((x - 0.5) * 2 * max).toFixed(2)}deg`);
      el.style.setProperty('--rx', `${((0.5 - y) * 2 * max).toFixed(2)}deg`);
      el.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
      el.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
    });
  });
  el.addEventListener('pointerleave', () => {
    cancelAnimationFrame(raf);
    rect = null;
    el.classList.remove('is-tilting');
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
  });
}

/** Wire up reveals and tilt inside `root`. Call again after injecting markup. */
export function enhance(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('[data-reveal]:not(.is-in)').forEach((el) => {
    if (revealObserver && !reducedMotion) revealObserver.observe(el);
    else el.classList.add('is-in');
  });
  if (finePointer && !reducedMotion) {
    root.querySelectorAll<HTMLElement>('[data-tilt]').forEach(bindTilt);
  }
}
enhance();

/* ---------- Counters: <span data-count="15" data-suffix="+"> ---------- */
const counters = document.querySelectorAll<HTMLElement>('[data-count]');
if (counters.length) {
  const run = (el: HTMLElement) => {
    const target = Number(el.dataset.count);
    const suffix = el.dataset.suffix ?? '';
    if (!Number.isFinite(target) || reducedMotion) return;
    const start = performance.now();
    const duration = 1600;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 4);
      el.textContent = `${Math.round(target * eased)}${suffix}`;
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  const io = new IntersectionObserver(
    (entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        run(entry.target as HTMLElement);
        observer.unobserve(entry.target);
      });
    },
    { threshold: 0.6 },
  );
  counters.forEach((el) => io.observe(el));
}

/* ---------- Look at the pointer: [data-look] gets --lx / --ly (-1..1) ----------
   The direction from the element's centre to the pointer, wherever the pointer
   is on the page. 3D pieces use it to face the viewer at rest (0, 0) and turn
   toward the cursor; they go back to facing forward when it leaves the window. */
if (finePointer && !reducedMotion) {
  const lookers = Array.from(document.querySelectorAll<HTMLElement>('[data-look]'));
  if (lookers.length) {
    const visible = new Set<HTMLElement>();
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        const el = entry.target as HTMLElement;
        if (entry.isIntersecting) visible.add(el);
        else visible.delete(el);
      });
    });
    lookers.forEach((el) => io.observe(el));

    let pointer: { x: number; y: number } | null = null;
    let raf = 0;
    const clamp = (value: number) => Math.max(-1, Math.min(1, value));
    const update = () => {
      raf = 0;
      // The distance at which an element is fully turned toward the pointer
      const reach = Math.max(window.innerWidth, window.innerHeight) * 0.55;
      visible.forEach((el) => {
        let x = 0;
        let y = 0;
        if (pointer) {
          const rect = el.getBoundingClientRect();
          x = clamp((pointer.x - (rect.left + rect.width / 2)) / reach);
          y = clamp((pointer.y - (rect.top + rect.height / 2)) / reach);
        }
        el.style.setProperty('--lx', x.toFixed(3));
        el.style.setProperty('--ly', y.toFixed(3));
      });
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    window.addEventListener(
      'pointermove',
      (event) => {
        if (event.pointerType === 'touch') return;
        pointer = { x: event.clientX, y: event.clientY };
        schedule();
      },
      { passive: true },
    );
    // relatedTarget is null when the pointer leaves the window
    document.addEventListener('mouseout', (event) => {
      if (event.relatedTarget) return;
      pointer = null;
      schedule();
    });
    window.addEventListener('blur', () => {
      pointer = null;
      schedule();
    });
    // Elements move under a still pointer while the page scrolls
    window.addEventListener('scroll', schedule, { passive: true });
  }
}

/* ---------- Pointer parallax: [data-parallax-root] sets --px / --py (-1..1) ---------- */
if (finePointer && !reducedMotion) {
  document.querySelectorAll<HTMLElement>('[data-parallax-root]').forEach((root) => {
    let raf = 0;
    root.addEventListener('pointermove', (event) => {
      const rect = root.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      const y = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        root.style.setProperty('--px', x.toFixed(3));
        root.style.setProperty('--py', y.toFixed(3));
      });
    });
    root.addEventListener('pointerleave', () => {
      root.style.setProperty('--px', '0');
      root.style.setProperty('--py', '0');
    });
  });
}
