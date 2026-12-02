// Portfolio grids are rendered at build time. This script adds the category
// filter and, because the pages are static, quietly refreshes the grid when
// the API has newer data than the last build.
import { API_URL } from '@/lib/config';
import { escapeHtml, normalizeProject, parseList, projectCardHTML, projectsSignature } from '@/lib/projects';
import { enhance } from './motion';
import { syncCarousels } from './carousel';

const ALL = 'Todos';

function applyFilter(grid: HTMLElement, category: string) {
  grid.querySelectorAll<HTMLElement>('.project-card').forEach((card) => {
    const show = category === ALL || card.dataset.category === category;
    const wasHidden = card.classList.contains('is-hidden');
    card.classList.toggle('is-hidden', !show);
    if (show && wasHidden) {
      card.classList.add('is-in');
      card.animate([{ opacity: 0, scale: 0.96 }, { opacity: 1, scale: 1 }], { duration: 450, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
    }
  });
}

function renderFilter(filter: HTMLElement, categories: string[], active: string) {
  filter.innerHTML = [ALL, ...categories]
    .map((c) => `<button type="button" class="filter-pill" data-category="${escapeHtml(c)}" aria-pressed="${c === active}">${escapeHtml(c)}</button>`)
    .join('');
  // A single category needs no filter
  filter.hidden = categories.length < 2;
}

document.querySelectorAll<HTMLElement>('[data-portfolio]').forEach(async (root) => {
  const grid = root.querySelector<HTMLElement>('[data-portfolio-grid]');
  const filter = root.querySelector<HTMLElement>('[data-portfolio-filter]');
  if (!grid) return;
  let active = ALL;

  filter?.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-category]');
    if (!button) return;
    active = button.dataset.category || ALL;
    filter.querySelectorAll('[data-category]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
    applyFilter(grid, active);
  });

  try {
    const response = await fetch(`${API_URL}${grid.dataset.endpoint || '/projects'}`, { signal: AbortSignal.timeout(12000) });
    const data = await response.json();
    if (!response.ok || !data?.success) return;

    const limit = Number(grid.dataset.limit) || Infinity;
    const projects = parseList<Record<string, unknown>>(data.data)
      .map(normalizeProject)
      .filter((p) => p.slug)
      .slice(0, limit);
    if (!projects.length || projectsSignature(projects) === grid.dataset.signature) return;

    const large = grid.dataset.large !== undefined;
    grid.innerHTML = projects.map((p, index) => projectCardHTML(p, { index, large, sizes: grid.dataset.sizes })).join('');
    grid.dataset.signature = projectsSignature(projects);
    if (filter) {
      const categories = [...new Set(projects.map((p) => p.category))];
      if (!categories.includes(active)) active = ALL;
      renderFilter(filter, categories, active);
    }
    applyFilter(grid, active);
    enhance(grid);
    syncCarousels(grid);
  } catch {
    // The build-time content stays in place.
  }
});
