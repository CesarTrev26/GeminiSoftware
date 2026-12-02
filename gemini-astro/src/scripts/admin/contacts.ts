// Contact form messages: list and detail drawer with status and notes.
import { api, errorMessage, session } from './api';
import { cache, CONTACT_STATUS, contactStatus, loadContacts, refreshStats } from './data';
import { renderInbox } from './inbox';
import type { Contact } from './types';
import {
  busy,
  confirmDialog,
  copyText,
  esc,
  fmtDateTime,
  icon,
  openPanel,
  options,
  qs,
  statusBadge,
  timeAgo,
  toast,
  whatsappUrl,
} from './ui';

export function render(root: HTMLElement, param?: string): void {
  renderInbox<Contact>(root, param, {
    key: 'contacts',
    title: 'Contactos',
    subtitle: 'Mensajes recibidos desde el formulario de contacto',
    colsClass: 'cols-contacts',
    head: ['Nombre', 'Contacto', 'Mensaje', 'Estado', 'Recibido'],
    searchPlaceholder: 'Buscar por nombre, correo o mensaje',
    statuses: CONTACT_STATUS,
    normalize: contactStatus,
    get: () => cache.contacts,
    load: loadContacts,
    isUnread: (c) => contactStatus(c.status) === 'NEW',
    searchFields: (c) => [c.name, c.email, c.phone, c.service, c.message],
    empty: { icon: 'mail', title: 'Aún no hay mensajes', text: 'Los mensajes del formulario de contacto aparecerán aquí.' },
    row: (c) => `
      <div class="row__cell row__lead">
        <div class="row__title truncate">${esc(c.name)}</div>
        <div class="row__sub truncate">${esc(c.service || 'Consulta general')}</div>
      </div>
      <div class="row__cell hide-sm">
        <div class="truncate">${esc(c.email)}</div>
        <div class="row__sub truncate">${esc(c.phone || 'Sin teléfono')}</div>
      </div>
      <div class="row__cell row__sub clamp-2">${esc(c.message)}</div>
      <div class="row__side">${statusBadge(CONTACT_STATUS[contactStatus(c.status)])}</div>
      <div class="row__cell row__sub cell-right">${esc(timeAgo(c.createdAt))}</div>`,
    open: openContact,
    csv: {
      filename: 'contactos',
      header: ['Fecha', 'Nombre', 'Correo', 'Teléfono', 'Servicio', 'Mensaje', 'Estado', 'Notas'],
      row: (c) => [
        fmtDateTime(c.createdAt),
        c.name,
        c.email,
        c.phone,
        c.service,
        c.message,
        CONTACT_STATUS[contactStatus(c.status)].label,
        c.notes,
      ],
    },
  });
}

function openContact(contact: Contact, repaint: () => void): void {
  const status = contactStatus(contact.status);
  const firstName = contact.name.trim().split(/\s+/)[0] ?? '';
  const mailto = `mailto:${contact.email}?subject=${encodeURIComponent('Tu mensaje a Gemini Software')}&body=${encodeURIComponent(`Hola ${firstName},\n\n`)}`;
  let dirty = false;

  const html = `
  <form class="panel" novalidate aria-labelledby="cd-title">
    <header class="panel__head">
      <div style="min-width:0">
        <h2 id="cd-title" class="truncate">${esc(contact.name)}</h2>
        <p>Recibido el ${esc(fmtDateTime(contact.createdAt))}</p>
      </div>
      <button type="button" class="icon-btn" data-close aria-label="Cerrar">${icon('x')}</button>
    </header>
    <div class="panel__body">
      <div class="detail">
        <div class="actions-row">
          <a class="btn btn--primary btn--sm" href="${esc(mailto)}">${icon('mail', 'ico--sm')}Responder por correo</a>
          ${
            contact.phone
              ? `<a class="btn btn--ghost btn--sm" href="${esc(whatsappUrl(contact.phone, `Hola ${firstName}, te escribimos de Gemini Software.`))}" target="_blank" rel="noopener">${icon('chat', 'ico--sm')}WhatsApp</a>
                 <a class="btn btn--ghost btn--sm" href="tel:${esc(contact.phone.replace(/[^\d+]/g, ''))}">${icon('phone', 'ico--sm')}Llamar</a>`
              : ''
          }
          <button type="button" class="btn btn--ghost btn--sm" data-copy>${icon('copy', 'ico--sm')}Copiar correo</button>
        </div>
        <section>
          <h3>Mensaje</h3>
          <div class="quote-box">${esc(contact.message)}</div>
        </section>
        <section>
          <h3>Datos</h3>
          <dl class="dl">
            <dt>Correo</dt><dd>${esc(contact.email)}</dd>
            <dt>Teléfono</dt><dd>${esc(contact.phone || 'No proporcionado')}</dd>
            <dt>Servicio de interés</dt><dd>${esc(contact.service || 'No especificado')}</dd>
            ${contact.source ? `<dt>Origen</dt><dd>${esc(contact.source)}</dd>` : ''}
          </dl>
        </section>
        <section class="manage">
          <div class="field">
            <label class="label" for="cd-status">Estado</label>
            <select class="select" id="cd-status" name="status">${options(
              Object.entries(CONTACT_STATUS).map(([key, def]): [string, string] => [key, def.label]),
              status,
            )}</select>
          </div>
          <div class="field">
            <label class="label" for="cd-notes">Notas internas</label>
            <textarea class="textarea" id="cd-notes" name="notes" rows="4" maxlength="2000" placeholder="Seguimiento, acuerdos, próximos pasos…">${esc(contact.notes)}</textarea>
          </div>
        </section>
      </div>
    </div>
    <footer class="panel__foot">
      ${session.isAdmin ? `<button type="button" class="btn btn--danger-ghost" data-delete>${icon('trash', 'ico--sm')}Eliminar</button><span class="grow"></span>` : ''}
      <button type="button" class="btn btn--ghost" data-close>Cerrar</button>
      <button type="submit" class="btn btn--primary" data-save>Guardar</button>
    </footer>
  </form>`;

  const panel = openPanel(qs<HTMLDialogElement>('#drawer'), html, { isDirty: () => dirty });
  const form = panel.root as HTMLFormElement;
  form.addEventListener('input', () => (dirty = true));
  form.addEventListener('change', () => (dirty = true));
  qs('[data-copy]', form).addEventListener('click', () => void copyText(contact.email, 'Correo copiado'));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const restore = busy(qs<HTMLButtonElement>('[data-save]', form));
    const nextStatus = qs<HTMLSelectElement>('[name="status"]', form).value;
    const notes = qs<HTMLTextAreaElement>('[name="notes"]', form).value.trim();
    try {
      await api(`/contacts/${contact.id}`, { method: 'PUT', body: { status: nextStatus, notes: notes || null } });
      contact.status = nextStatus;
      contact.notes = notes || null;
      dirty = false;
      repaint();
      refreshStats();
      toast('Contacto actualizado');
      panel.close();
    } catch (error) {
      if (panel.isOpen) {
        restore();
        toast(errorMessage(error, 'No se pudo guardar el contacto.'), 'error');
      }
    }
  });

  form.querySelector('[data-delete]')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: `¿Eliminar el mensaje de ${contact.name}?`,
      message: 'Se borrará el mensaje junto con sus notas. Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar mensaje',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/contacts/${contact.id}`, { method: 'DELETE' });
      if (cache.contacts) {
        cache.contacts.items = cache.contacts.items.filter((c) => c.id !== contact.id);
        cache.contacts.total = Math.max(0, cache.contacts.total - 1);
      }
      repaint();
      refreshStats();
      toast('Mensaje eliminado');
      panel.close();
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  });
}
