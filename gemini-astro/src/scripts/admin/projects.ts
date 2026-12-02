// Projects: searchable list with one-click publish / feature toggles.
import { api, errorMessage, session } from './api';
import { cache, imageUrl, loadProjects, refreshStats, thumbUrl } from './data';
import { openProjectEditor } from './project-editor';
import type { Project } from './types';
import {
  badge,
  confirmDialog,
  debounce,
  emptyState,
  errorState,
  esc,
  icon,
  initials,
  matches,
  options,
  qs,
  skeletonRows,
  toast,
} from './ui';

type Filter = 'all' | 'published' | 'draft' | 'featured' | 'inProgress';

const FILTERS: Array<[Filter, string, (p: Project) => boolean]> = [
  ['all', 'Todos', () => true],
  ['published', 'Publicados', (p) => p.published],
  ['draft', 'Borradores', (p) => !p.published],
  ['featured', 'Destacados', (p) => p.featured],
  ['inProgress', 'En progreso', (p) => p.inProgress],
];

const state = { query: '', filter: 'all' as Filter, category: '' };

export function render(root: HTMLElement, param?: string): void {
  root.innerHTML = `
    <div data-view="projects">
      <header class="view-head">
        <div><h1>Proyectos</h1><p>El portafolio que se muestra en el sitio</p></div>
        <div class="view-head__actions">
          <button type="button" class="btn btn--primary" data-action="new">${icon('plus', 'ico--sm')}Nuevo proyecto</button>
        </div>
      </header>
      <div class="toolbar">
        <label class="search"><span class="sr-only">Buscar proyectos</span>${icon('search')}
          <input class="input" type="search" placeholder="Buscar por título, cliente o tecnología" value="${esc(state.query)}" data-search />
        </label>
        <div class="pills" role="group" aria-label="Filtrar por estado" data-pills></div>
        <span class="toolbar__spacer"></span>
        <select class="select select--sm" aria-label="Filtrar por categoría" data-category hidden></select>
      </div>
      <div class="card list" data-list aria-live="polite"></div>
    </div>`;
  const view = root.firstElementChild as HTMLElement;
  const list = qs('[data-list]', view);
  const pills = qs('[data-pills]', view);
  const categorySelect = qs<HTMLSelectElement>('[data-category]', view);

  const paint = () => {
    const projects = cache.projects;
    if (!projects) return;

    pills.innerHTML = FILTERS.map(
      ([key, label, test]) =>
        `<button type="button" class="pill" data-filter="${key}" aria-pressed="${state.filter === key}">${label}<span class="pill__n">${projects.filter(test).length}</span></button>`,
    ).join('');

    const categories = [...new Set(projects.map((p) => p.category).filter(Boolean))].sort();
    if (state.category && !categories.includes(state.category)) state.category = '';
    categorySelect.hidden = categories.length < 2;
    categorySelect.innerHTML = options([['', 'Todas las categorías'], ...categories.map((c): [string, string] => [c, c])], state.category);

    const test = FILTERS.find(([key]) => key === state.filter)?.[2] ?? (() => true);
    const visible = projects.filter(
      (p) =>
        test(p) &&
        (!state.category || p.category === state.category) &&
        matches(state.query, p.title, p.client, p.category, p.subtitle, p.tags.join(' ')),
    );

    if (!projects.length) {
      list.innerHTML = emptyState(
        'folder',
        'Aún no hay proyectos',
        'Crea el primero para que aparezca en el portafolio del sitio.',
        `<button type="button" class="btn btn--primary btn--sm" data-action="new">${icon('plus', 'ico--sm')}Nuevo proyecto</button>`,
      );
      return;
    }
    if (!visible.length) {
      list.innerHTML = emptyState(
        'search',
        'Sin resultados',
        'Ningún proyecto coincide con la búsqueda o los filtros.',
        '<button type="button" class="btn btn--ghost btn--sm" data-action="clear">Quitar filtros</button>',
      );
      return;
    }

    list.innerHTML = `
      <div class="list__head cols-projects">
        <span></span><span>Proyecto</span><span>Categoría</span><span>Estado</span><span><span class="sr-only">Destacado</span></span><span class="cell-right">Acciones</span>
      </div>
      <ul>${visible.map(row).join('')}</ul>`;
  };

  const row = (p: Project) => {
    const cover = p.images[0]?.url;
    const meta = [p.client, p.year].filter(Boolean).join(' · ');
    return `
      <li class="row cols-projects" data-id="${esc(p.id)}">
        <div class="thumb" aria-hidden="true">${esc(initials(p.title))}${cover ? `<img src="${esc(thumbUrl(cover))}" data-full="${esc(imageUrl(cover))}" alt="" loading="lazy" />` : ''}</div>
        <div class="row__cell row__lead">
          <button type="button" class="row__title truncate" data-action="edit" style="display:block;max-width:100%;text-align:left">${esc(p.title)}</button>
          <div class="row__sub truncate">${esc(meta || p.subtitle || '—')}</div>
        </div>
        <div class="row__cell hide-sm">${badge(p.category, 'neutral', true)}</div>
        <div class="row__cell stack">
          ${badge(p.published ? 'Publicado' : 'Borrador', p.published ? 'good' : 'warn')}
          ${p.inProgress ? badge('En progreso', 'info') : ''}
        </div>
        <div class="row__side">
          <button type="button" class="icon-btn star" data-action="feature" aria-pressed="${p.featured}" aria-label="${p.featured ? 'Quitar de destacados' : 'Marcar como destacado'}" title="${p.featured ? 'Destacado' : 'Destacar'}">${icon('star')}</button>
        </div>
        <div class="row__actions">
          <label class="switch" title="${p.published ? 'Publicado' : 'Borrador'}" style="margin-right:6px">
            <input type="checkbox" data-action="publish"${p.published ? ' checked' : ''} />
            <span class="switch__track"></span><span class="sr-only">Publicado</span>
          </label>
          ${p.published ? `<a class="icon-btn" href="/portfolio/${esc(p.slug)}" target="_blank" rel="noopener" aria-label="Ver en el sitio" title="Ver en el sitio">${icon('external')}</a>` : ''}
          <button type="button" class="icon-btn" data-action="edit" aria-label="Editar ${esc(p.title)}" title="Editar">${icon('edit')}</button>
          ${session.isAdmin ? `<button type="button" class="icon-btn icon-btn--danger" data-action="delete" aria-label="Eliminar ${esc(p.title)}" title="Eliminar">${icon('trash')}</button>` : ''}
        </div>
      </li>`;
  };

  const refresh = async () => {
    if (!cache.projects) list.innerHTML = skeletonRows();
    try {
      await loadProjects();
      if (view.isConnected) paint();
    } catch (error) {
      if (!view.isConnected) return;
      if (cache.projects) toast(errorMessage(error), 'error');
      else list.innerHTML = errorState(errorMessage(error), 'retry');
    }
  };

  const find = (target: Element) => cache.projects?.find((p) => p.id === target.closest<HTMLElement>('[data-id]')?.dataset.id);

  /** Saves one flag right away and rolls the row back if the server refuses. */
  const toggle = async (project: Project, key: 'published' | 'featured', value: boolean) => {
    const previous = project[key];
    project[key] = value;
    paint();
    try {
      await api(`/projects/${project.id}`, { method: 'PUT', body: { [key]: value } });
      const messages = {
        published: value ? 'Proyecto publicado' : 'Proyecto guardado como borrador',
        featured: value ? 'Proyecto destacado' : 'Proyecto quitado de destacados',
      };
      toast(messages[key]);
      refreshStats();
    } catch (error) {
      project[key] = previous;
      if (view.isConnected) paint();
      toast(errorMessage(error), 'error');
    }
  };

  const remove = async (project: Project) => {
    const ok = await confirmDialog({
      title: `¿Eliminar “${project.title}”?`,
      message: 'El proyecto y sus imágenes dejarán de aparecer en el sitio. Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar proyecto',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/projects/${project.id}`, { method: 'DELETE' });
      cache.projects = (cache.projects ?? []).filter((p) => p.id !== project.id);
      if (view.isConnected) paint();
      refreshStats();
      toast('Proyecto eliminado');
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  const edit = (project: Project | null) => openProjectEditor(project, () => view.isConnected && paint());

  view.addEventListener('click', (event) => {
    const target = event.target as Element;
    const filter = target.closest<HTMLElement>('[data-filter]');
    if (filter) {
      state.filter = filter.dataset.filter as Filter;
      paint();
      return;
    }
    const action = target.closest<HTMLElement>('[data-action]')?.dataset.action;
    if (!action || action === 'publish') return;
    if (action === 'new') return edit(null);
    if (action === 'retry') return void refresh();
    if (action === 'clear') {
      state.query = '';
      state.filter = 'all';
      state.category = '';
      qs<HTMLInputElement>('[data-search]', view).value = '';
      return paint();
    }
    const project = find(target);
    if (!project) return;
    if (action === 'edit') edit(project);
    else if (action === 'feature') void toggle(project, 'featured', !project.featured);
    else if (action === 'delete') void remove(project);
  });
  view.addEventListener('change', (event) => {
    const target = event.target as HTMLElement;
    if (target === categorySelect) {
      state.category = categorySelect.value;
      paint();
    } else if (target instanceof HTMLInputElement && target.dataset.action === 'publish') {
      const project = find(target);
      if (project) void toggle(project, 'published', target.checked);
    }
  });
  qs<HTMLInputElement>('[data-search]', view).addEventListener(
    'input',
    debounce((event: Event) => {
      state.query = (event.target as HTMLInputElement).value;
      paint();
    }, 150),
  );
  // Thumbnails: fall back to the full image, then to the initials behind it
  view.addEventListener(
    'error',
    (event) => {
      const img = event.target as HTMLImageElement;
      if (img.tagName !== 'IMG') return;
      const full = img.dataset.full;
      if (full && img.src !== full && !img.dataset.retried) {
        img.dataset.retried = '1';
        img.src = full;
      } else {
        img.remove();
      }
    },
    true,
  );

  paint();
  void refresh().then(() => {
    if (!view.isConnected) return;
    if (param === 'nuevo') edit(null);
    else if (param) {
      const project = cache.projects?.find((p) => p.id === param);
      if (project) edit(project);
    }
  });
}
