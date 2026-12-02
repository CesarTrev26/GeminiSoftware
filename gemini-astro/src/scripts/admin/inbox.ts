// Shared list for the three "inbox" sections (contacts, quotes, chat
// conversations): search, status filter with counts, paging and CSV export.
import { errorMessage } from './api';
import type { Paged, StatusDef } from './types';
import { debounce, downloadCsv, emptyState, errorState, esc, icon, matches, qs, skeletonRows, toast } from './ui';

interface Item {
  id: string;
  status: string;
  createdAt: string;
}

export interface InboxConfig<T extends Item> {
  key: string;
  title: string;
  subtitle: string;
  colsClass: string;
  head: string[];
  searchPlaceholder: string;
  statuses: Record<string, StatusDef>;
  normalize(status: string): string;
  get(): Paged<T> | null;
  load(page?: number): Promise<Paged<T>>;
  /** Cells of one row (the <li> wrapper is added here). */
  row(item: T): string;
  isUnread?(item: T): boolean;
  searchFields(item: T): unknown[];
  empty: { icon: string; title: string; text: string };
  /** Opens the detail drawer; `repaint` refreshes the list after a change. */
  open(item: T, repaint: () => void): void;
  csv?: { filename: string; header: string[]; row(item: T): unknown[] };
}

const states = new Map<string, { query: string; filter: string }>();

export function renderInbox<T extends Item>(root: HTMLElement, param: string | undefined, config: InboxConfig<T>): void {
  const state = states.get(config.key) ?? { query: '', filter: 'ALL' };
  states.set(config.key, state);

  root.innerHTML = `
    <div data-view="${config.key}">
      <header class="view-head">
        <div><h1>${esc(config.title)}</h1><p>${esc(config.subtitle)}</p></div>
        <div class="view-head__actions">
          ${config.csv ? `<button type="button" class="btn btn--ghost" data-action="export">${icon('download', 'ico--sm')}Exportar CSV</button>` : ''}
          <button type="button" class="btn btn--ghost" data-action="reload">${icon('refresh', 'ico--sm')}Actualizar</button>
        </div>
      </header>
      <div class="toolbar">
        <label class="search"><span class="sr-only">Buscar</span>${icon('search')}
          <input class="input" type="search" placeholder="${esc(config.searchPlaceholder)}" value="${esc(state.query)}" data-search />
        </label>
        <div class="pills" role="group" aria-label="Filtrar por estado" data-pills></div>
      </div>
      <div class="card list" data-list aria-live="polite"></div>
      <p class="toolbar__meta" data-meta style="margin-top:10px"></p>
    </div>`;
  const view = root.firstElementChild as HTMLElement;
  const list = qs('[data-list]', view);
  const pills = qs('[data-pills]', view);
  const meta = qs('[data-meta]', view);

  const visibleItems = (): T[] => {
    const items = config.get()?.items ?? [];
    return items.filter(
      (item) =>
        (state.filter === 'ALL' || config.normalize(item.status) === state.filter) &&
        matches(state.query, ...config.searchFields(item)),
    );
  };

  const paint = () => {
    const paged = config.get();
    if (!paged) return;
    const { items } = paged;

    const counts: Record<string, number> = {};
    for (const item of items) {
      const key = config.normalize(item.status);
      counts[key] = (counts[key] ?? 0) + 1;
    }
    pills.innerHTML = [['ALL', 'Todos', items.length] as const, ...Object.entries(config.statuses).map(([key, def]) => [key, def.label, counts[key] ?? 0] as const)]
      .map(
        ([key, label, n]) =>
          `<button type="button" class="pill" data-filter="${key}" aria-pressed="${state.filter === key}">${esc(label)}<span class="pill__n">${n}</span></button>`,
      )
      .join('');

    const visible = visibleItems();
    const more = paged.page < paged.pages;
    meta.textContent = items.length
      ? `Mostrando ${visible.length} de ${paged.total}${more ? ` · ${items.length} cargados` : ''}`
      : '';

    if (!items.length) {
      list.innerHTML = emptyState(config.empty.icon, config.empty.title, config.empty.text);
      return;
    }
    if (!visible.length) {
      list.innerHTML = emptyState(
        'search',
        'Sin resultados',
        'Nada coincide con la búsqueda o el filtro.',
        '<button type="button" class="btn btn--ghost btn--sm" data-action="clear">Quitar filtros</button>',
      );
      return;
    }
    list.innerHTML = `
      <div class="list__head ${config.colsClass}">${config.head.map((label, i) => `<span${i === config.head.length - 1 ? ' class="cell-right"' : ''}>${esc(label)}</span>`).join('')}</div>
      <ul>${visible
        .map(
          (item) =>
            `<li class="row row--click ${config.colsClass}${config.isUnread?.(item) ? ' row--unread' : ''}" data-id="${esc(item.id)}" tabindex="0" role="button">${config.row(item)}</li>`,
        )
        .join('')}</ul>
      ${more ? '<div class="list-foot"><button type="button" class="btn btn--ghost btn--sm" data-action="more">Cargar más</button></div>' : ''}`;
  };

  const refresh = async (page = 1) => {
    if (!config.get()) list.innerHTML = skeletonRows();
    try {
      await config.load(page);
      if (view.isConnected) paint();
    } catch (error) {
      if (!view.isConnected) return;
      if (config.get()) toast(errorMessage(error), 'error');
      else list.innerHTML = errorState(errorMessage(error), 'reload');
    }
  };

  const open = (id: string | undefined) => {
    const item = config.get()?.items.find((entry) => entry.id === id);
    if (item) config.open(item, () => view.isConnected && paint());
  };

  view.addEventListener('click', (event) => {
    const target = event.target as Element;
    const filter = target.closest<HTMLElement>('[data-filter]');
    if (filter) {
      state.filter = filter.dataset.filter as string;
      return paint();
    }
    const action = target.closest<HTMLElement>('[data-action]')?.dataset.action;
    if (action === 'reload') return void refresh().then(() => view.isConnected && config.get() && toast('Lista actualizada', 'info'));
    if (action === 'more') return void refresh((config.get()?.page ?? 1) + 1);
    if (action === 'clear') {
      state.query = '';
      state.filter = 'ALL';
      qs<HTMLInputElement>('[data-search]', view).value = '';
      return paint();
    }
    if (action === 'export' && config.csv) {
      const rows = visibleItems();
      if (!rows.length) return toast('No hay registros para exportar.', 'info');
      downloadCsv(`${config.csv.filename}-${new Date().toISOString().slice(0, 10)}.csv`, config.csv.header, rows.map(config.csv.row));
      return;
    }
    // Links and buttons inside a row keep their own behaviour
    if (target.closest('a, button')) return;
    open(target.closest<HTMLElement>('.row[data-id]')?.dataset.id);
  });
  view.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement;
    if ((event.key === 'Enter' || event.key === ' ') && target.matches('.row[data-id]')) {
      event.preventDefault();
      open(target.dataset.id);
    }
  });
  qs<HTMLInputElement>('[data-search]', view).addEventListener(
    'input',
    debounce((event: Event) => {
      state.query = (event.target as HTMLInputElement).value;
      paint();
    }, 150),
  );

  paint();
  void refresh().then(() => {
    if (view.isConnected && param) open(param);
  });
}
