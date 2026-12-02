// Create / edit a portfolio project: details, structured content blocks,
// images (uploaded on save), results and publishing options.
import type Quill from 'quill';
import { api, errorMessage, uploadImage } from './api';
import { cache, imageUrl, loadProjects, refreshStats } from './data';
import type { Project } from './types';
import { busy, esc, icon, openPanel, qs, qsa, slugify, toast } from './ui';

type BlockType = 'text' | 'two-column' | 'highlight' | 'cards';
type BlockData = Record<string, string> & { type: BlockType };

interface ImageItem {
  key: string;
  url: string;
  alt: string;
  caption: string;
  file?: File;
  preview?: string;
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

const BLOCKS: Record<BlockType, { label: string; icon: string }> = {
  text: { label: 'Texto', icon: 'text' },
  'two-column': { label: 'Dos columnas', icon: 'columns' },
  highlight: { label: 'Destacado', icon: 'info' },
  cards: { label: 'Tres tarjetas', icon: 'grid' },
};

// ---------- Quill (loaded the first time a rich-text block is shown) ----------
type QuillCtor = typeof Quill;
let quillPromise: Promise<QuillCtor> | null = null;

function loadQuill(): Promise<QuillCtor> {
  quillPromise ??= Promise.all([import('quill'), import('quill/dist/quill.snow.css')])
    .then(([mod]) => {
      // The package is CommonJS: depending on the bundler the class is the
      // module itself, its default export, or one level deeper
      const candidate = mod as unknown as { default?: unknown };
      const inner = candidate.default as { default?: unknown } | undefined;
      const ctor = typeof inner?.default === 'function' ? inner.default : (inner ?? candidate);
      if (typeof ctor !== 'function') throw new Error('Quill no se pudo inicializar');
      return ctor as QuillCtor;
    })
    .catch((error) => {
      quillPromise = null;
      throw error;
    });
  return quillPromise;
}

const TOOLBAR_FULL = [[{ header: [2, 3, false] }], ['bold', 'italic', 'underline'], [{ list: 'ordered' }, { list: 'bullet' }], ['link'], ['clean']];
const TOOLBAR_COMPACT = [[{ header: [3, false] }], ['bold', 'italic'], [{ list: 'ordered' }, { list: 'bullet' }], ['clean']];

const isEmptyHtml = (html: string): boolean => html.replace(/<(?!img|iframe|video)[^>]*>/gi, '').replace(/&nbsp;/g, ' ').trim() === '';

function parseBlocks(longDescription: string | null | undefined): BlockData[] {
  const raw = (longDescription ?? '').trim();
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((b): b is BlockData => !!b && typeof b === 'object' && (b as BlockData).type in BLOCKS);
    }
  } catch {
    // Older projects stored plain HTML: edit it as a single text block
  }
  return [{ type: 'text', content: raw }];
}

const field = (id: string, label: string, control: string, opts: { required?: boolean; hint?: string; cls?: string } = {}) => `
  <div class="field ${opts.cls ?? ''}">
    <label class="label" for="${id}">${label}${opts.required ? ' <span class="req" aria-hidden="true">*</span>' : ''}</label>
    ${control}
    ${opts.hint ? `<p class="hint">${opts.hint}</p>` : ''}
    <p class="error-text" data-error-for="${id}" hidden></p>
  </div>`;

export function openProjectEditor(project: Project | null, onSaved: () => void): void {
  const isEdit = !!project;
  const categories = [...new Set((cache.projects ?? []).map((p) => p.category).filter(Boolean))].sort();
  let dirty = false;
  let saving = false;
  let slugTouched = isEdit;
  let keySeq = 0;
  const tags: string[] = [...(project?.tags ?? [])];
  const images: ImageItem[] = (project?.images ?? []).map((img) => ({
    key: `img-${keySeq++}`,
    url: img.url,
    alt: img.alt ?? '',
    caption: img.caption ?? '',
  }));
  const editors = new WeakMap<Element, Quill>();

  const html = `
  <form class="panel" novalidate aria-labelledby="pe-title">
    <header class="panel__head">
      <div>
        <h2 id="pe-title">${isEdit ? 'Editar proyecto' : 'Nuevo proyecto'}</h2>
        ${isEdit ? `<p class="truncate">${esc(project.title)}</p>` : '<p>Los campos con * son obligatorios</p>'}
      </div>
      <button type="button" class="icon-btn" data-close aria-label="Cerrar">${icon('x')}</button>
    </header>
    <div class="panel__body">
      <div class="editor__layout">
        <div class="editor__main">
          <section class="section">
            <div class="section__head"><div><h3>Información</h3></div></div>
            <div class="form-grid">
              ${field('pe-name', 'Título', `<input class="input" id="pe-name" name="title" required maxlength="120" value="${esc(project?.title)}" placeholder="Nombre del proyecto" />`, { required: true })}
              ${field('pe-slug', 'Dirección (slug)', `<input class="input" id="pe-slug" name="slug" required maxlength="120" value="${esc(project?.slug)}" placeholder="nombre-del-proyecto" autocapitalize="off" spellcheck="false" />`, { required: true, hint: 'geminisoftware.mx/portfolio/<strong data-slug-preview></strong>' })}
              ${field('pe-category', 'Categoría', `<input class="input" id="pe-category" name="category" required list="pe-categories" value="${esc(project?.category)}" placeholder="Sitio web, E-commerce…" /><datalist id="pe-categories">${categories.map((c) => `<option value="${esc(c)}"></option>`).join('')}</datalist>`, { required: true })}
              ${field('pe-client', 'Cliente', `<input class="input" id="pe-client" name="client" value="${esc(project?.client)}" placeholder="Nombre del cliente" />`)}
              ${field('pe-year', 'Año', `<input class="input" id="pe-year" name="year" required inputmode="numeric" maxlength="9" value="${esc(project?.year ?? String(new Date().getFullYear()))}" placeholder="2026" />`, { required: true })}
              ${field(
                'pe-type',
                'Tipo de proyecto',
                `<select class="select" id="pe-type" name="projectType">
                  <option value="">Sin especificar</option>
                  <option value="Development"${project?.projectType === 'Development' ? ' selected' : ''}>Desarrollo nuevo</option>
                  <option value="Redesign"${project?.projectType === 'Redesign' ? ' selected' : ''}>Rediseño</option>
                </select>`,
              )}
              ${field('pe-subtitle', 'Subtítulo', `<input class="input" id="pe-subtitle" name="subtitle" maxlength="160" value="${esc(project?.subtitle)}" placeholder="Una línea que resume el proyecto" />`, { cls: 'span-all' })}
              ${field('pe-description', 'Descripción corta', `<textarea class="textarea" id="pe-description" name="description" required rows="3" maxlength="400" placeholder="Aparece en las tarjetas del portafolio">${esc(project?.description)}</textarea>`, { required: true, cls: 'span-all', hint: '<span data-count-for="pe-description"></span>' })}
              ${field('pe-duration', 'Duración', `<input class="input" id="pe-duration" name="duration" value="${esc(project?.duration)}" placeholder="Ej. 3 meses" />`)}
              ${field('pe-website', 'Sitio web', `<input class="input" id="pe-website" name="website" inputmode="url" value="${esc(project?.website)}" placeholder="https://…" autocapitalize="off" spellcheck="false" />`)}
              <div class="field span-all">
                <label class="label" for="pe-tag-input">Tecnologías <small>(Enter o coma para agregar)</small></label>
                <div class="chips" data-chips><input id="pe-tag-input" type="text" placeholder="React, Node.js…" autocomplete="off" /></div>
              </div>
            </div>
          </section>

          <section class="section">
            <div class="section__head">
              <div><h3>Contenido de la página</h3><p>Bloques que forman la descripción completa del proyecto</p></div>
            </div>
            <div class="blocks" data-blocks></div>
            <p class="hint" data-blocks-empty>Aún no hay bloques. Agrega el primero:</p>
            <div class="add-block" style="margin-top:12px">
              ${(Object.keys(BLOCKS) as BlockType[])
                .map((type) => `<button type="button" class="btn btn--ghost btn--sm" data-add-block="${type}">${icon(BLOCKS[type].icon, 'ico--sm')}${BLOCKS[type].label}</button>`)
                .join('')}
            </div>
          </section>

          <section class="section">
            <div class="section__head">
              <div><h3>Imágenes</h3><p>La primera es la portada. Se suben al guardar · JPG, PNG, WebP o GIF de hasta 5 MB</p></div>
            </div>
            <label class="dropzone" data-dropzone>
              ${icon('upload')}
              <span><strong>Arrastra imágenes aquí</strong> o haz clic para elegirlas</span>
              <input type="file" class="sr-only" accept="${IMAGE_TYPES.join(',')}" multiple data-file-input />
            </label>
            <div class="img-grid" data-images></div>
          </section>

          <section class="section">
            <div class="section__head">
              <div><h3>Resultados</h3><p>Métricas clave, por ejemplo “+50%” · “Aumento en ventas”</p></div>
              <button type="button" class="btn btn--ghost btn--sm" data-add-result>${icon('plus', 'ico--sm')}Agregar resultado</button>
            </div>
            <div class="rep" data-results></div>
          </section>
        </div>

        <aside class="editor__aside">
          <div class="section">
            <h3 style="font-size:14.5px;font-weight:600">Publicación</h3>
            <div class="toggle-row">
              <div><strong>Publicado</strong><small data-published-note></small></div>
              <label class="switch"><input type="checkbox" name="published"${project?.published ? ' checked' : ''} /><span class="switch__track"></span><span class="sr-only">Publicado</span></label>
            </div>
            <div class="toggle-row">
              <div><strong>Destacado</strong><small>Aparece primero y en la página de inicio</small></div>
              <label class="switch"><input type="checkbox" name="featured"${project?.featured ? ' checked' : ''} /><span class="switch__track"></span><span class="sr-only">Destacado</span></label>
            </div>
            <div class="toggle-row">
              <div><strong>En progreso</strong><small>Muestra la etiqueta “En desarrollo”</small></div>
              <label class="switch"><input type="checkbox" name="inProgress"${project?.inProgress ? ' checked' : ''} /><span class="switch__track"></span><span class="sr-only">En progreso</span></label>
            </div>
            ${field('pe-order', 'Orden', `<input class="input" id="pe-order" name="order" type="number" step="1" value="${esc(project?.order ?? 0)}" />`, { hint: 'Los números menores aparecen primero' })}
            ${isEdit && project.published ? `<a class="btn btn--ghost btn--sm" href="/portfolio/${esc(project.slug)}" target="_blank" rel="noopener">${icon('external', 'ico--sm')}Ver en el sitio</a>` : ''}
          </div>
        </aside>
      </div>
    </div>
    <footer class="panel__foot">
      <p class="grow" data-save-note></p>
      <button type="button" class="btn btn--ghost" data-close>Cancelar</button>
      <button type="submit" class="btn btn--primary" data-save>${icon('check', 'ico--sm')}${isEdit ? 'Guardar cambios' : 'Crear proyecto'}</button>
    </footer>
  </form>`;

  const panel = openPanel(qs<HTMLDialogElement>('#editor'), html, {
    isDirty: () => dirty && !saving,
    onClose: () => images.forEach((img) => img.preview && URL.revokeObjectURL(img.preview)),
  });
  const form = panel.root as HTMLFormElement;
  const input = <T extends HTMLElement = HTMLInputElement>(name: string) => qs<T>(`[name="${name}"]`, form);
  const markDirty = () => (dirty = true);

  form.addEventListener('input', markDirty);
  form.addEventListener('change', markDirty);

  // ----- Title → slug, slug preview, counters -----
  const title = input('title');
  const slug = input('slug');
  const slugPreview = qs('[data-slug-preview]', form);
  const syncSlug = () => (slugPreview.textContent = slug.value || '…');
  title.addEventListener('input', () => {
    if (!slugTouched) slug.value = slugify(title.value);
    syncSlug();
  });
  slug.addEventListener('input', () => {
    slugTouched = true;
    syncSlug();
  });
  slug.addEventListener('blur', () => {
    slug.value = slugify(slug.value);
    syncSlug();
  });
  syncSlug();

  const description = input<HTMLTextAreaElement>('description');
  const counter = qs('[data-count-for="pe-description"]', form);
  const syncCount = () => (counter.textContent = `${description.value.length} / ${description.maxLength} caracteres`);
  description.addEventListener('input', syncCount);
  syncCount();

  const published = input('published');
  const publishedNote = qs('[data-published-note]', form);
  const syncPublished = () =>
    (publishedNote.textContent = published.checked ? 'Visible en el sitio' : 'Borrador: no aparece en el sitio');
  published.addEventListener('change', syncPublished);
  syncPublished();

  // ----- Tags -----
  const chips = qs('[data-chips]', form);
  const tagInput = qs<HTMLInputElement>('input', chips);
  const paintTags = () => {
    qsa('.chip', chips).forEach((chip) => chip.remove());
    tagInput.insertAdjacentHTML(
      'beforebegin',
      tags
        .map((tag, i) => `<span class="chip">${esc(tag)}<button type="button" data-remove-tag="${i}" aria-label="Quitar ${esc(tag)}">${icon('x', 'ico--sm')}</button></span>`)
        .join(''),
    );
  };
  const addTags = (text: string) => {
    const added = text
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t && !tags.some((existing) => existing.toLowerCase() === t.toLowerCase()));
    if (!added.length) return;
    tags.push(...added);
    markDirty();
    paintTags();
  };
  tagInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      addTags(tagInput.value);
      tagInput.value = '';
    } else if (event.key === 'Backspace' && !tagInput.value && tags.length) {
      tags.pop();
      markDirty();
      paintTags();
    }
  });
  tagInput.addEventListener('blur', () => {
    addTags(tagInput.value);
    tagInput.value = '';
  });
  tagInput.addEventListener('paste', (event) => {
    const text = event.clipboardData?.getData('text') ?? '';
    if (!text.includes(',')) return;
    event.preventDefault();
    addTags(text);
  });
  chips.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLElement>('[data-remove-tag]');
    if (button) {
      tags.splice(Number(button.dataset.removeTag), 1);
      markDirty();
      paintTags();
    } else {
      tagInput.focus();
    }
  });
  paintTags();

  // ----- Results -----
  const results = qs('[data-results]', form);
  const addResult = (value = '', label = '', focus = false) => {
    results.insertAdjacentHTML(
      'beforeend',
      `<div class="rep__row">
        <input class="input" data-result-value value="${esc(value)}" placeholder="Valor (ej. +50%)" aria-label="Valor" />
        <input class="input" data-result-label value="${esc(label)}" placeholder="Descripción (ej. Aumento en ventas)" aria-label="Descripción" />
        <button type="button" class="icon-btn icon-btn--danger" data-remove-row aria-label="Quitar resultado">${icon('trash')}</button>
      </div>`,
    );
    if (focus) qs<HTMLInputElement>('.rep__row:last-child input', results).focus();
  };
  (project?.results ?? []).forEach((r) => addResult(r.value, r.label));
  qs('[data-add-result]', form).addEventListener('click', () => {
    addResult('', '', true);
    markDirty();
  });
  results.addEventListener('click', (event) => {
    const button = (event.target as Element).closest('[data-remove-row]');
    if (!button) return;
    button.closest('.rep__row')?.remove();
    markDirty();
  });

  // ----- Images -----
  const imageGrid = qs('[data-images]', form);
  const paintImages = () => {
    imageGrid.innerHTML = images
      .map(
        (img, i) => `
        <figure class="img-card" data-key="${img.key}">
          <div class="img-card__pic">
            <img src="${esc(img.preview ?? imageUrl(img.url))}" alt="" loading="lazy" />
            ${i === 0 ? '<span class="img-card__flag">Portada</span>' : ''}
            ${img.file ? '<span class="img-card__flag img-card__flag--new">Por subir</span><div class="img-card__bar"><i></i></div>' : ''}
          </div>
          <input class="input" data-img-field="alt" value="${esc(img.alt)}" placeholder="Texto alternativo" aria-label="Texto alternativo" />
          <input class="input" data-img-field="caption" value="${esc(img.caption)}" placeholder="Leyenda (opcional)" aria-label="Leyenda" />
          <div class="img-card__tools">
            <div style="display:flex">
              <button type="button" class="icon-btn" data-img-move="-1" aria-label="Mover antes"${i === 0 ? ' disabled' : ''}>${icon('left')}</button>
              <button type="button" class="icon-btn" data-img-move="1" aria-label="Mover después"${i === images.length - 1 ? ' disabled' : ''}>${icon('right')}</button>
            </div>
            <button type="button" class="icon-btn icon-btn--danger" data-img-remove aria-label="Quitar imagen">${icon('trash')}</button>
          </div>
        </figure>`,
      )
      .join('');
  };
  const addFiles = (files: Iterable<File>) => {
    let added = 0;
    for (const file of files) {
      if (!IMAGE_TYPES.includes(file.type)) {
        toast(`"${file.name}" no es una imagen JPG, PNG, WebP o GIF.`, 'error');
      } else if (file.size > MAX_IMAGE_BYTES) {
        toast(`"${file.name}" pesa más de 5 MB.`, 'error');
      } else {
        images.push({ key: `img-${keySeq++}`, url: '', alt: '', caption: '', file, preview: URL.createObjectURL(file) });
        added++;
      }
    }
    if (added) {
      markDirty();
      paintImages();
    }
  };
  const fileInput = qs<HTMLInputElement>('[data-file-input]', form);
  fileInput.addEventListener('change', () => {
    addFiles(fileInput.files ?? []);
    fileInput.value = '';
  });
  const dropzone = qs('[data-dropzone]', form);
  for (const type of ['dragenter', 'dragover']) {
    dropzone.addEventListener(type, (event) => {
      event.preventDefault();
      dropzone.classList.add('is-over');
    });
  }
  for (const type of ['dragleave', 'drop']) {
    dropzone.addEventListener(type, () => dropzone.classList.remove('is-over'));
  }
  dropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    addFiles((event as DragEvent).dataTransfer?.files ?? []);
  });
  imageGrid.addEventListener('input', (event) => {
    const target = event.target as HTMLInputElement;
    const item = images.find((img) => img.key === target.closest<HTMLElement>('[data-key]')?.dataset.key);
    const key = target.dataset.imgField as 'alt' | 'caption' | undefined;
    if (item && key) item[key] = target.value;
  });
  imageGrid.addEventListener('click', (event) => {
    const target = event.target as Element;
    const index = images.findIndex((img) => img.key === target.closest<HTMLElement>('[data-key]')?.dataset.key);
    if (index < 0) return;
    const move = target.closest<HTMLElement>('[data-img-move]');
    if (move) {
      const to = index + Number(move.dataset.imgMove);
      if (to < 0 || to >= images.length) return;
      [images[index], images[to]] = [images[to], images[index]];
    } else if (target.closest('[data-img-remove]')) {
      const [removed] = images.splice(index, 1);
      if (removed.preview) URL.revokeObjectURL(removed.preview);
    } else {
      return;
    }
    markDirty();
    paintImages();
  });
  paintImages();

  // ----- Content blocks -----
  const blocks = qs('[data-blocks]', form);
  const blocksEmpty = qs('[data-blocks-empty]', form);
  const syncBlocksEmpty = () => (blocksEmpty.hidden = blocks.children.length > 0);

  /** Rich-text slot: Quill when it loads, a plain HTML textarea if it cannot. */
  const mountRichText = (slot: HTMLElement, initial: string, compact: boolean) => {
    slot.dataset.html = initial;
    slot.innerHTML = '<div class="quill-loading"><span class="spinner"></span>Cargando editor…</div>';
    loadQuill()
      .then((QuillClass) => {
        if (!slot.isConnected) return;
        slot.innerHTML = '<div></div>';
        const editor = new QuillClass(slot.firstElementChild as Element, {
          theme: 'snow',
          placeholder: 'Escribe aquí…',
          modules: { toolbar: compact ? TOOLBAR_COMPACT : TOOLBAR_FULL },
        });
        if (initial) editor.setContents(editor.clipboard.convert(initial), 'silent');
        editor.on('text-change', (_delta, _old, source) => {
          if (source === 'user') markDirty();
        });
        editors.set(slot, editor);
      })
      .catch(() => {
        if (!slot.isConnected) return;
        slot.innerHTML = `<textarea class="textarea" rows="6" data-html-fallback aria-label="Contenido en HTML">${esc(initial)}</textarea><p class="hint">No se pudo cargar el editor visual; puedes editar el HTML directamente.</p>`;
      });
  };
  const richTextValue = (slot: HTMLElement): string => {
    const editor = editors.get(slot);
    if (editor) return isEmptyHtml(editor.root.innerHTML) ? '' : editor.root.innerHTML;
    const fallback = slot.querySelector<HTMLTextAreaElement>('[data-html-fallback]');
    return fallback ? fallback.value : (slot.dataset.html ?? '');
  };

  const addBlock = (data: BlockData, focus = false) => {
    const el = document.createElement('div');
    el.className = 'block';
    el.dataset.type = data.type;
    const def = BLOCKS[data.type];
    let body = '';
    if (data.type === 'text') {
      body = '<div data-rich="content"></div>';
    } else if (data.type === 'two-column') {
      body = `<div class="block__cols">
        <div><span class="label">Columna izquierda</span><div data-rich="left" data-compact></div></div>
        <div><span class="label">Columna derecha</span><div data-rich="right" data-compact></div></div>
      </div>`;
    } else if (data.type === 'highlight') {
      body = `<textarea class="textarea" rows="3" data-plain="content" placeholder="Texto destacado o nota importante…" aria-label="Texto destacado">${esc(data.content)}</textarea>`;
    } else {
      body = `<div class="block__cols block__cols--3">${[1, 2, 3]
        .map(
          (n) => `<div>
            <input class="input" data-plain="card${n}Title" value="${esc(data[`card${n}Title`])}" placeholder="Título ${n}" aria-label="Título de la tarjeta ${n}" />
            <textarea class="textarea" rows="3" data-plain="card${n}Content" placeholder="Contenido…" aria-label="Contenido de la tarjeta ${n}">${esc(data[`card${n}Content`])}</textarea>
          </div>`,
        )
        .join('')}</div>`;
    }
    el.innerHTML = `
      <div class="block__head">
        <span style="display:inline-flex;align-items:center;gap:8px">${icon(def.icon, 'ico--sm')}${def.label}</span>
        <div>
          <button type="button" class="icon-btn" data-block-move="-1" aria-label="Subir bloque">${icon('up')}</button>
          <button type="button" class="icon-btn" data-block-move="1" aria-label="Bajar bloque">${icon('down')}</button>
          <button type="button" class="icon-btn icon-btn--danger" data-block-remove aria-label="Quitar bloque">${icon('trash')}</button>
        </div>
      </div>
      <div class="block__body">${body}</div>`;
    blocks.appendChild(el);
    qsa('[data-rich]', el).forEach((slot) => mountRichText(slot, data[slot.dataset.rich as string] ?? '', 'compact' in slot.dataset));
    syncBlocksEmpty();
    if (focus) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const readBlocks = (): BlockData[] =>
    qsa('.block', blocks).map((el) => {
      const data = { type: el.dataset.type as BlockType } as BlockData;
      qsa('[data-rich]', el).forEach((slot) => (data[slot.dataset.rich as string] = richTextValue(slot)));
      qsa<HTMLInputElement | HTMLTextAreaElement>('[data-plain]', el).forEach(
        (control) => (data[control.dataset.plain as string] = control.value),
      );
      return data;
    });

  parseBlocks(project?.longDescription).forEach((block) => addBlock(block));
  syncBlocksEmpty();
  form.addEventListener('click', (event) => {
    const target = event.target as Element;
    const add = target.closest<HTMLElement>('[data-add-block]');
    if (add) {
      addBlock({ type: add.dataset.addBlock as BlockType } as BlockData, true);
      markDirty();
      return;
    }
    const block = target.closest<HTMLElement>('.block');
    if (!block) return;
    const move = target.closest<HTMLElement>('[data-block-move]');
    if (move) {
      const sibling = move.dataset.blockMove === '-1' ? block.previousElementSibling : block.nextElementSibling;
      if (!sibling) return;
      if (move.dataset.blockMove === '-1') blocks.insertBefore(block, sibling);
      else blocks.insertBefore(sibling, block);
      markDirty();
    } else if (target.closest('[data-block-remove]')) {
      block.remove();
      syncBlocksEmpty();
      markDirty();
    }
  });

  // ----- Validation & save -----
  const setError = (id: string, message: string) => {
    const control = qs<HTMLElement>(`#${id}`, form);
    const error = qs(`[data-error-for="${id}"]`, form);
    control.setAttribute('aria-invalid', message ? 'true' : 'false');
    error.textContent = message;
    error.hidden = !message;
  };
  const validate = (): boolean => {
    const required: Array<[id: string, name: string, message: string]> = [
      ['pe-name', 'title', 'Escribe el título del proyecto'],
      ['pe-slug', 'slug', 'Escribe la dirección del proyecto'],
      ['pe-category', 'category', 'Indica la categoría'],
      ['pe-year', 'year', 'Indica el año'],
      ['pe-description', 'description', 'Escribe una descripción corta'],
    ];
    let firstInvalid: string | null = null;
    for (const [id, name, message] of required) {
      const empty = !input<HTMLInputElement>(name).value.trim();
      setError(id, empty ? message : '');
      if (empty) firstInvalid ??= id;
    }
    const website = input('website');
    let websiteError = '';
    if (website.value.trim()) {
      if (!/^https?:\/\//i.test(website.value.trim())) website.value = `https://${website.value.trim()}`;
      try {
        new URL(website.value);
      } catch {
        websiteError = 'Escribe una dirección válida, por ejemplo https://ejemplo.com';
      }
    }
    setError('pe-website', websiteError);
    if (websiteError) firstInvalid ??= 'pe-website';
    if (firstInvalid) {
      const control = qs<HTMLElement>(`#${firstInvalid}`, form);
      control.scrollIntoView({ block: 'center', behavior: 'smooth' });
      control.focus({ preventScroll: true });
    }
    return !firstInvalid;
  };
  form.addEventListener('input', (event) => {
    const target = event.target as HTMLElement;
    if (target.getAttribute('aria-invalid') === 'true' && target.id) setError(target.id, '');
  });

  const saveNote = qs('[data-save-note]', form);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving) return;
    addTags(tagInput.value);
    tagInput.value = '';
    if (!validate()) {
      toast('Revisa los campos marcados.', 'error');
      return;
    }
    saving = true;
    const restore = busy(qs<HTMLButtonElement>('[data-save]', form));
    try {
      // Upload new images first; the ones already uploaded keep their URL, so
      // retrying after a failure does not upload them twice
      const pending = images.filter((img) => img.file);
      for (const [i, img] of pending.entries()) {
        saveNote.textContent = `Subiendo imagen ${i + 1} de ${pending.length}…`;
        const bar = imageGrid.querySelector<HTMLElement>(`[data-key="${img.key}"] .img-card__bar i`);
        const path = await uploadImage(img.file as File, (fraction) => {
          if (bar) bar.style.width = `${Math.round(fraction * 100)}%`;
        });
        img.url = imageUrl(path);
        img.file = undefined;
      }
      if (pending.length) paintImages();
      saveNote.textContent = 'Guardando…';

      const value = (name: string) => input<HTMLInputElement>(name).value.trim();
      const blockData = readBlocks();
      const payload = {
        title: value('title'),
        slug: slugify(value('slug')),
        category: value('category'),
        client: value('client') || null,
        year: value('year'),
        subtitle: value('subtitle') || null,
        description: value('description'),
        longDescription: blockData.length ? JSON.stringify(blockData) : null,
        duration: value('duration') || null,
        website: value('website') || null,
        projectType: value('projectType') || null,
        tags,
        results: qsa('.rep__row', results)
          .map((row) => ({
            value: qs<HTMLInputElement>('[data-result-value]', row).value.trim(),
            label: qs<HTMLInputElement>('[data-result-label]', row).value.trim(),
          }))
          .filter((r) => r.value && r.label),
        images: images.map((img) => ({ url: img.url, alt: img.alt.trim() || null, caption: img.caption.trim() || null })),
        order: Number.parseInt(value('order'), 10) || 0,
        published: published.checked,
        featured: input('featured').checked,
        inProgress: input('inProgress').checked,
      };

      await api(isEdit ? `/projects/${project.id}` : '/projects', { method: isEdit ? 'PUT' : 'POST', body: payload });
      await loadProjects().catch(() => undefined);
      refreshStats();
      toast(isEdit ? 'Proyecto actualizado' : 'Proyecto creado');
      panel.close();
      onSaved();
    } catch (error) {
      saveNote.textContent = '';
      if (panel.isOpen) {
        restore();
        toast(errorMessage(error, 'No se pudo guardar el proyecto.'), 'error');
      }
    } finally {
      saving = false;
    }
  });

  if (!isEdit) title.focus();
}
