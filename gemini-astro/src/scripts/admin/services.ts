// Services: list with ordering and publishing, plus the edit drawer (including
// the feature list shown on the home page cards).
import { serviceIcons } from '@/lib/icons';
import { api, errorMessage, session } from './api';
import { cache, loadServices, refreshStats } from './data';
import type { Service } from './types';
import {
  badge,
  busy,
  confirmDialog,
  emptyState,
  errorState,
  esc,
  icon,
  openPanel,
  parseList,
  qs,
  qsa,
  rawIcon,
  skeletonRows,
  slugify,
  toast,
} from './ui';

const ICON_LABELS: Record<string, string> = {
  code: 'Desarrollo web',
  mobile: 'Apps móviles',
  software: 'Software',
  'shopping-cart': 'E-commerce',
  marketing: 'Marketing',
  design: 'Diseño UX/UI',
  maintenance: 'Mantenimiento',
};

const serviceIconSvg = (name: string | null | undefined, className = '') =>
  rawIcon(serviceIcons[name ?? ''] ?? serviceIcons.code, className);

export function render(root: HTMLElement, param?: string): void {
  root.innerHTML = `
    <div data-view="services">
      <header class="view-head">
        <div><h1>Servicios</h1><p>Las tarjetas de servicios de la página de inicio, en el orden en que aparecen</p></div>
        <div class="view-head__actions">
          <button type="button" class="btn btn--primary" data-action="new">${icon('plus', 'ico--sm')}Nuevo servicio</button>
        </div>
      </header>
      <div class="card list" data-list aria-live="polite"></div>
    </div>`;
  const view = root.firstElementChild as HTMLElement;
  const list = qs('[data-list]', view);

  const paint = () => {
    const services = cache.services;
    if (!services) return;
    if (!services.length) {
      list.innerHTML = emptyState(
        'grid',
        'Aún no hay servicios',
        'Mientras no haya servicios publicados, el sitio muestra una lista predeterminada.',
        `<button type="button" class="btn btn--primary btn--sm" data-action="new">${icon('plus', 'ico--sm')}Nuevo servicio</button>`,
      );
      return;
    }
    list.innerHTML = `
      <div class="list__head cols-services">
        <span></span><span>Servicio</span><span>Características</span><span>Estado</span><span class="cell-right">Acciones</span>
      </div>
      <ul>${services
        .map((s, i) => {
          const features = parseList(s.features);
          return `
          <li class="row cols-services" data-id="${esc(s.id)}">
            <div class="tile-ico hide-sm">${serviceIconSvg(s.icon, 'ico--lg')}</div>
            <div class="row__cell row__lead">
              <button type="button" class="row__title truncate" data-action="edit" style="display:block;max-width:100%;text-align:left">${esc(s.title)}</button>
              <div class="row__sub truncate">${esc(s.description)}</div>
            </div>
            <div class="row__cell row__sub hide-sm">${features.length ? `${features.length} característica${features.length === 1 ? '' : 's'}` : 'Sin características'}</div>
            <div class="row__cell">${badge(s.published ? 'Publicado' : 'Borrador', s.published ? 'good' : 'warn')}</div>
            <div class="row__actions">
              <label class="switch" title="${s.published ? 'Publicado' : 'Borrador'}" style="margin-right:6px">
                <input type="checkbox" data-action="publish"${s.published ? ' checked' : ''} />
                <span class="switch__track"></span><span class="sr-only">Publicado</span>
              </label>
              <button type="button" class="icon-btn" data-action="up" aria-label="Subir ${esc(s.title)}" title="Subir"${i === 0 ? ' disabled' : ''}>${icon('up')}</button>
              <button type="button" class="icon-btn" data-action="down" aria-label="Bajar ${esc(s.title)}" title="Bajar"${i === services.length - 1 ? ' disabled' : ''}>${icon('down')}</button>
              <button type="button" class="icon-btn" data-action="edit" aria-label="Editar ${esc(s.title)}" title="Editar">${icon('edit')}</button>
              ${session.isAdmin ? `<button type="button" class="icon-btn icon-btn--danger" data-action="delete" aria-label="Eliminar ${esc(s.title)}" title="Eliminar">${icon('trash')}</button>` : ''}
            </div>
          </li>`;
        })
        .join('')}</ul>`;
  };

  const refresh = async () => {
    if (!cache.services) list.innerHTML = skeletonRows(4);
    try {
      await loadServices();
      if (view.isConnected) paint();
    } catch (error) {
      if (!view.isConnected) return;
      if (cache.services) toast(errorMessage(error), 'error');
      else list.innerHTML = errorState(errorMessage(error), 'retry');
    }
  };

  const find = (target: Element) => cache.services?.find((s) => s.id === target.closest<HTMLElement>('[data-id]')?.dataset.id);

  const togglePublished = async (service: Service, value: boolean) => {
    service.published = value;
    paint();
    try {
      await api(`/services/${service.id}`, { method: 'PUT', body: { published: value } });
      toast(value ? 'Servicio publicado' : 'Servicio guardado como borrador');
      refreshStats();
    } catch (error) {
      service.published = !value;
      if (view.isConnected) paint();
      toast(errorMessage(error), 'error');
    }
  };

  /** Moves a service one place and saves the new position of every row that changed. */
  const move = async (service: Service, delta: -1 | 1) => {
    const services = cache.services;
    if (!services) return;
    const from = services.indexOf(service);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= services.length) return;
    [services[from], services[to]] = [services[to], services[from]];
    const changed = services.filter((s, i) => s.order !== i + 1);
    services.forEach((s, i) => (s.order = i + 1));
    paint();
    try {
      await Promise.all(changed.map((s) => api(`/services/${s.id}`, { method: 'PUT', body: { order: s.order } })));
    } catch (error) {
      toast(errorMessage(error, 'No se pudo guardar el orden.'), 'error');
      void refresh();
    }
  };

  const remove = async (service: Service) => {
    const ok = await confirmDialog({
      title: `¿Eliminar “${service.title}”?`,
      message: 'El servicio dejará de aparecer en el sitio. Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar servicio',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/services/${service.id}`, { method: 'DELETE' });
      cache.services = (cache.services ?? []).filter((s) => s.id !== service.id);
      if (view.isConnected) paint();
      refreshStats();
      toast('Servicio eliminado');
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  const edit = (service: Service | null) => openServiceEditor(service, () => view.isConnected && paint());

  view.addEventListener('click', (event) => {
    const target = event.target as Element;
    const action = target.closest<HTMLElement>('[data-action]')?.dataset.action;
    if (!action || action === 'publish') return;
    if (action === 'new') return edit(null);
    if (action === 'retry') return void refresh();
    const service = find(target);
    if (!service) return;
    if (action === 'edit') edit(service);
    else if (action === 'up') void move(service, -1);
    else if (action === 'down') void move(service, 1);
    else if (action === 'delete') void remove(service);
  });
  view.addEventListener('change', (event) => {
    const target = event.target as HTMLInputElement;
    if (target.dataset.action !== 'publish') return;
    const service = find(target);
    if (service) void togglePublished(service, target.checked);
  });

  paint();
  void refresh().then(() => {
    if (view.isConnected && param === 'nuevo') edit(null);
  });
}

function openServiceEditor(service: Service | null, onSaved: () => void): void {
  const isEdit = !!service;
  const selectedIcon = service?.icon && serviceIcons[service.icon] ? service.icon : 'code';
  let dirty = false;
  let saving = false;
  let slugTouched = isEdit;

  const html = `
  <form class="panel" novalidate aria-labelledby="se-title">
    <header class="panel__head">
      <div><h2 id="se-title">${isEdit ? 'Editar servicio' : 'Nuevo servicio'}</h2></div>
      <button type="button" class="icon-btn" data-close aria-label="Cerrar">${icon('x')}</button>
    </header>
    <div class="panel__body">
      <section class="section">
        <div class="form-grid">
          <div class="field span-all">
            <label class="label" for="se-name">Título <span class="req" aria-hidden="true">*</span></label>
            <input class="input" id="se-name" name="title" required maxlength="80" value="${esc(service?.title)}" placeholder="Nombre del servicio" />
            <p class="error-text" data-error-for="se-name" hidden></p>
          </div>
          <div class="field span-all">
            <label class="label" for="se-slug">Identificador (slug) <span class="req" aria-hidden="true">*</span></label>
            <input class="input" id="se-slug" name="slug" required maxlength="80" value="${esc(service?.slug)}" placeholder="nombre-del-servicio" autocapitalize="off" spellcheck="false" />
            <p class="error-text" data-error-for="se-slug" hidden></p>
          </div>
          <div class="field span-all">
            <label class="label" for="se-description">Descripción <span class="req" aria-hidden="true">*</span></label>
            <textarea class="textarea" id="se-description" name="description" required rows="4" maxlength="500" placeholder="Qué incluye el servicio y a quién le sirve">${esc(service?.description)}</textarea>
            <p class="error-text" data-error-for="se-description" hidden></p>
          </div>
        </div>
      </section>
      <section class="section">
        <div class="section__head">
          <div><h3>Características</h3><p>Los puntos que se listan en la tarjeta del servicio</p></div>
          <button type="button" class="btn btn--ghost btn--sm" data-add-feature>${icon('plus', 'ico--sm')}Agregar</button>
        </div>
        <div class="rep" data-features></div>
      </section>
      <section class="section">
        <div class="section__head"><div><h3>Icono</h3><p>También define a qué sección de la página de servicios enlaza la tarjeta</p></div></div>
        <div class="icon-picker" role="radiogroup" aria-label="Icono del servicio">
          ${Object.keys(ICON_LABELS)
            .map(
              (name) => `<label class="icon-option">
                <input type="radio" name="icon" value="${name}"${name === selectedIcon ? ' checked' : ''} />
                ${serviceIconSvg(name)}<span>${ICON_LABELS[name]}</span>
              </label>`,
            )
            .join('')}
        </div>
      </section>
      <section class="section">
        <div class="toggle-row">
          <div><strong>Publicado</strong><small>Los borradores no aparecen en el sitio</small></div>
          <label class="switch"><input type="checkbox" name="published"${!isEdit || service.published ? ' checked' : ''} /><span class="switch__track"></span><span class="sr-only">Publicado</span></label>
        </div>
      </section>
    </div>
    <footer class="panel__foot">
      <button type="button" class="btn btn--ghost" data-close>Cancelar</button>
      <button type="submit" class="btn btn--primary" data-save>${icon('check', 'ico--sm')}${isEdit ? 'Guardar cambios' : 'Crear servicio'}</button>
    </footer>
  </form>`;

  const panel = openPanel(qs<HTMLDialogElement>('#drawer'), html, { isDirty: () => dirty && !saving });
  const form = panel.root as HTMLFormElement;
  const control = <T extends HTMLElement = HTMLInputElement>(name: string) => qs<T>(`[name="${name}"]`, form);
  const markDirty = () => (dirty = true);
  form.addEventListener('input', markDirty);
  form.addEventListener('change', markDirty);

  const title = control('title');
  const slug = control('slug');
  title.addEventListener('input', () => {
    if (!slugTouched) slug.value = slugify(title.value);
  });
  slug.addEventListener('input', () => (slugTouched = true));
  slug.addEventListener('blur', () => (slug.value = slugify(slug.value)));

  const features = qs('[data-features]', form);
  const addFeature = (value = '', focus = false) => {
    features.insertAdjacentHTML(
      'beforeend',
      `<div class="rep__row rep__row--single">
        <input class="input" data-feature value="${esc(value)}" maxlength="120" placeholder="Ej. Diseño responsivo" aria-label="Característica" />
        <button type="button" class="icon-btn icon-btn--danger" data-remove-row aria-label="Quitar característica">${icon('trash')}</button>
      </div>`,
    );
    if (focus) qs<HTMLInputElement>('.rep__row:last-child input', features).focus();
  };
  parseList(service?.features).forEach((feature) => addFeature(feature));
  qs('[data-add-feature]', form).addEventListener('click', () => {
    addFeature('', true);
    markDirty();
  });
  features.addEventListener('click', (event) => {
    const button = (event.target as Element).closest('[data-remove-row]');
    if (!button) return;
    button.closest('.rep__row')?.remove();
    markDirty();
  });
  // Enter in a feature adds the next one instead of submitting the form
  features.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if ((event.target as HTMLInputElement).value.trim()) addFeature('', true);
  });

  const setError = (id: string, message: string) => {
    qs(`#${id}`, form).setAttribute('aria-invalid', message ? 'true' : 'false');
    const error = qs(`[data-error-for="${id}"]`, form);
    error.textContent = message;
    error.hidden = !message;
  };
  form.addEventListener('input', (event) => {
    const target = event.target as HTMLElement;
    if (target.getAttribute('aria-invalid') === 'true' && target.id) setError(target.id, '');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving) return;
    const required: Array<[id: string, name: string, message: string]> = [
      ['se-name', 'title', 'Escribe el título del servicio'],
      ['se-slug', 'slug', 'Escribe el identificador'],
      ['se-description', 'description', 'Escribe la descripción'],
    ];
    let firstInvalid: string | null = null;
    for (const [id, name, message] of required) {
      const empty = !control(name).value.trim();
      setError(id, empty ? message : '');
      if (empty) firstInvalid ??= id;
    }
    if (firstInvalid) {
      qs<HTMLElement>(`#${firstInvalid}`, form).focus();
      return;
    }

    saving = true;
    const restore = busy(qs<HTMLButtonElement>('[data-save]', form));
    try {
      const payload = {
        title: title.value.trim(),
        slug: slugify(slug.value),
        description: control('description').value.trim(),
        icon: qs<HTMLInputElement>('[name="icon"]:checked', form).value,
        // Sent as a JSON string (the column type): every backend version stores
        // it as is, while older ones reject an array
        features: JSON.stringify(
          qsa<HTMLInputElement>('[data-feature]', features)
            .map((input) => input.value.trim())
            .filter(Boolean),
        ),
        published: control('published').checked,
        // New services go to the end of the list
        order: isEdit ? service.order : (cache.services?.length ?? 0) + 1,
      };
      await api(isEdit ? `/services/${service.id}` : '/services', { method: isEdit ? 'PUT' : 'POST', body: payload });
      await loadServices().catch(() => undefined);
      refreshStats();
      toast(isEdit ? 'Servicio actualizado' : 'Servicio creado');
      panel.close();
      onSaved();
    } catch (error) {
      if (panel.isOpen) {
        restore();
        const message = errorMessage(error, 'No se pudo guardar el servicio.');
        if (/slug/i.test(message)) setError('se-slug', 'Ya existe un servicio con este identificador');
        toast(message, 'error');
      }
    } finally {
      saving = false;
    }
  });

  if (!isEdit) title.focus();
}
