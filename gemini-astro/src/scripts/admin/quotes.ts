// Quote requests (the /cotizar questionnaire): list and detail drawer with
// status, quoted amount and notes.
import { api, errorMessage } from './api';
import { cache, loadQuotes, QUOTE_STATUS, quoteStatus, refreshStats } from './data';
import { renderInbox } from './inbox';
import type { Quote } from './types';
import {
  badge,
  busy,
  confirmDialog,
  esc,
  fmtDateTime,
  fmtMoney,
  icon,
  openPanel,
  options,
  parseList,
  qs,
  statusBadge,
  timeAgo,
  toast,
  whatsappUrl,
} from './ui';

const amountOf = (quote: Quote): number | null => {
  if (quote.quotedAmount === null || quote.quotedAmount === undefined || quote.quotedAmount === '') return null;
  const n = Number(quote.quotedAmount);
  return Number.isFinite(n) ? n : null;
};

export function render(root: HTMLElement, param?: string): void {
  renderInbox<Quote>(root, param, {
    key: 'quotes',
    title: 'Cotizaciones',
    subtitle: 'Solicitudes recibidas desde el cuestionario de cotización',
    colsClass: 'cols-quotes',
    head: ['Empresa', 'Contacto', 'Plataforma', 'Presupuesto', 'Estado', 'Recibida'],
    searchPlaceholder: 'Buscar por empresa, giro o correo',
    statuses: QUOTE_STATUS,
    normalize: quoteStatus,
    get: () => cache.quotes,
    load: loadQuotes,
    isUnread: (q) => quoteStatus(q.status) === 'NEW',
    searchFields: (q) => [q.companyName, q.businessType, q.contactEmail, q.contactPhone, q.platform, q.budget],
    empty: { icon: 'doc', title: 'Aún no hay cotizaciones', text: 'Las solicitudes del cuestionario de cotización aparecerán aquí.' },
    row: (q) => `
      <div class="row__cell row__lead">
        <div class="row__title truncate">${esc(q.companyName)}</div>
        <div class="row__sub truncate">${esc(q.businessType)}</div>
      </div>
      <div class="row__cell hide-sm">
        <div class="truncate">${esc(q.contactEmail || 'Sin correo')}</div>
        <div class="row__sub truncate">${esc(q.contactPhone || 'Sin teléfono')}</div>
      </div>
      <div class="row__cell row__sub truncate hide-sm">${esc(q.platform || 'Sin especificar')}</div>
      <div class="row__cell row__sub truncate">${esc(q.budget || 'Sin presupuesto')}</div>
      <div class="row__side">${statusBadge(QUOTE_STATUS[quoteStatus(q.status)])}</div>
      <div class="row__cell row__sub cell-right">${esc(timeAgo(q.createdAt))}</div>`,
    open: openQuote,
    csv: {
      filename: 'cotizaciones',
      header: ['Fecha', 'Empresa', 'Giro', 'Correo', 'Teléfono', 'Objetivo', 'Plataforma', 'Páginas', 'Tienda en línea', 'Presupuesto', 'Lanzamiento', 'Estado', 'Monto cotizado', 'Notas'],
      row: (q) => [
        fmtDateTime(q.createdAt),
        q.companyName,
        q.businessType,
        q.contactEmail,
        q.contactPhone,
        q.websiteGoal,
        q.platform,
        q.pageCount,
        q.hasStore ? 'Sí' : 'No',
        q.budget,
        q.launchDate,
        QUOTE_STATUS[quoteStatus(q.status)].label,
        amountOf(q) ?? '',
        q.notes,
      ],
    },
  });
}

const tagList = (value: unknown, extra?: string | null): string => {
  const items = parseList(value);
  if (extra?.trim()) items.push(extra.trim());
  return items.length ? `<div class="stack">${items.map((item) => badge(item, 'neutral', true)).join('')}</div>` : '';
};

/** Rows of a definition list; entries without a value are left out. */
const rows = (entries: Array<[label: string, value: string | null | undefined, raw?: boolean]>): string =>
  entries
    .filter(([, value]) => value && value.trim())
    .map(([label, value, raw]) => `<dt>${esc(label)}</dt><dd>${raw ? value : esc(value)}</dd>`)
    .join('');

function openQuote(quote: Quote, repaint: () => void): void {
  const status = quoteStatus(quote.status);
  const amount = amountOf(quote);
  let dirty = false;

  const links = (quote.inspirationUrls ?? '')
    .split(/[\s,]+/)
    .filter((url) => /^https?:\/\//i.test(url))
    .map((url) => `<a class="link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`)
    .join('<br />');

  const project = rows([
    ['Objetivo del sitio', quote.websiteGoal],
    ['Plataforma', quote.platform],
    ['Motivo', quote.platformReason],
    ['Diseño', quote.hasDesign],
    ['Identidad visual', tagList(quote.visualIdentity), true],
    ['Referencias', links || quote.inspirationUrls, !!links],
    ['Número de páginas', quote.pageCount],
    ['Páginas', tagList(quote.pages, quote.customPages), true],
    ['Funciones', tagList(quote.features, quote.customFeatures), true],
    ['Contenido', quote.contentProvider],
  ]);
  const store = quote.hasStore
    ? rows([
        ['Productos', quote.productCount || 'Sin especificar'],
        ['Funciones de tienda', tagList(quote.storeFeatures), true],
      ])
    : '';
  const delivery = rows([
    ['Presupuesto', quote.budget],
    ['Fecha de lanzamiento', quote.launchDate],
    ['Capacitación', quote.needsTraining ? 'Sí, la necesita' : 'No'],
    ['Soporte', quote.supportPeriod],
  ]);

  const html = `
  <form class="panel" novalidate aria-labelledby="qd-title">
    <header class="panel__head">
      <div style="min-width:0">
        <h2 id="qd-title" class="truncate">${esc(quote.companyName)}</h2>
        <p class="truncate">${esc(quote.businessType)} · ${esc(fmtDateTime(quote.createdAt))}</p>
      </div>
      <button type="button" class="icon-btn" data-close aria-label="Cerrar">${icon('x')}</button>
    </header>
    <div class="panel__body">
      <div class="detail">
        <div class="actions-row">
          ${
            quote.contactEmail
              ? `<a class="btn btn--primary btn--sm" href="mailto:${esc(quote.contactEmail)}?subject=${esc(encodeURIComponent(`Cotización para ${quote.companyName}`))}">${icon('mail', 'ico--sm')}Enviar correo</a>`
              : ''
          }
          ${
            quote.contactPhone
              ? `<a class="btn btn--ghost btn--sm" href="${esc(whatsappUrl(quote.contactPhone, `Hola, te escribimos de Gemini Software sobre la cotización de ${quote.companyName}.`))}" target="_blank" rel="noopener">${icon('chat', 'ico--sm')}WhatsApp</a>
                 <a class="btn btn--ghost btn--sm" href="tel:${esc(quote.contactPhone.replace(/[^\d+]/g, ''))}">${icon('phone', 'ico--sm')}Llamar</a>`
              : ''
          }
        </div>
        <section>
          <h3>Contacto</h3>
          <dl class="dl">
            <dt>Correo</dt><dd>${esc(quote.contactEmail || 'No proporcionado')}</dd>
            <dt>Teléfono</dt><dd>${esc(quote.contactPhone || 'No proporcionado')}</dd>
          </dl>
        </section>
        ${project ? `<section><h3>Proyecto</h3><dl class="dl">${project}</dl></section>` : ''}
        ${quote.hasStore ? `<section><h3>Tienda en línea</h3><dl class="dl">${store}</dl></section>` : ''}
        ${delivery ? `<section><h3>Entrega y presupuesto</h3><dl class="dl">${delivery}</dl></section>` : ''}
        ${quote.additionalInfo?.trim() ? `<section><h3>Comentarios del cliente</h3><div class="quote-box">${esc(quote.additionalInfo)}</div></section>` : ''}
        <section class="manage">
          <div class="form-grid">
            <div class="field">
              <label class="label" for="qd-status">Estado</label>
              <select class="select" id="qd-status" name="status">${options(
                Object.entries(QUOTE_STATUS).map(([key, def]): [string, string] => [key, def.label]),
                status,
              )}</select>
            </div>
            <div class="field">
              <label class="label" for="qd-amount">Monto cotizado <small>(MXN)</small></label>
              <input class="input" id="qd-amount" name="amount" type="number" min="0" step="0.01" inputmode="decimal" value="${amount ?? ''}" placeholder="0" />
              <p class="hint" data-amount-hint>${amount !== null ? esc(fmtMoney(amount)) : ''}</p>
            </div>
          </div>
          <div class="field">
            <label class="label" for="qd-notes">Notas internas</label>
            <textarea class="textarea" id="qd-notes" name="notes" rows="4" maxlength="2000" placeholder="Alcance acordado, seguimiento, motivo de cierre…">${esc(quote.notes)}</textarea>
          </div>
        </section>
      </div>
    </div>
    <footer class="panel__foot">
      <button type="button" class="btn btn--danger-ghost" data-delete>${icon('trash', 'ico--sm')}Eliminar</button><span class="grow"></span>
      <button type="button" class="btn btn--ghost" data-close>Cerrar</button>
      <button type="submit" class="btn btn--primary" data-save>Guardar</button>
    </footer>
  </form>`;

  const panel = openPanel(qs<HTMLDialogElement>('#drawer'), html, { isDirty: () => dirty });
  const form = panel.root as HTMLFormElement;
  form.addEventListener('input', () => (dirty = true));
  form.addEventListener('change', () => (dirty = true));

  const amountInput = qs<HTMLInputElement>('[name="amount"]', form);
  const amountHint = qs('[data-amount-hint]', form);
  amountInput.addEventListener('input', () => {
    const n = Number(amountInput.value);
    amountHint.textContent = amountInput.value && Number.isFinite(n) ? fmtMoney(n) : '';
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const raw = amountInput.value.trim();
    const quotedAmount = raw === '' ? null : Number(raw);
    if (quotedAmount !== null && (!Number.isFinite(quotedAmount) || quotedAmount < 0)) {
      amountInput.setAttribute('aria-invalid', 'true');
      amountInput.focus();
      return toast('Escribe un monto válido.', 'error');
    }
    amountInput.removeAttribute('aria-invalid');
    const restore = busy(qs<HTMLButtonElement>('[data-save]', form));
    const nextStatus = qs<HTMLSelectElement>('[name="status"]', form).value;
    const notes = qs<HTMLTextAreaElement>('[name="notes"]', form).value.trim();
    try {
      await api(`/quotes/${quote.id}`, { method: 'PATCH', body: { status: nextStatus, notes: notes || null, quotedAmount } });
      quote.status = nextStatus;
      quote.notes = notes || null;
      quote.quotedAmount = quotedAmount;
      dirty = false;
      repaint();
      refreshStats();
      toast('Cotización actualizada');
      panel.close();
    } catch (error) {
      if (panel.isOpen) {
        restore();
        toast(errorMessage(error, 'No se pudo guardar la cotización.'), 'error');
      }
    }
  });

  qs('[data-delete]', form).addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: `¿Eliminar la cotización de ${quote.companyName}?`,
      message: 'Se borrará la solicitud completa junto con sus notas. Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar cotización',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/quotes/${quote.id}`, { method: 'DELETE' });
      if (cache.quotes) {
        cache.quotes.items = cache.quotes.items.filter((q) => q.id !== quote.id);
        cache.quotes.total = Math.max(0, cache.quotes.total - 1);
      }
      repaint();
      refreshStats();
      toast('Cotización eliminada');
      panel.close();
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  });
}
