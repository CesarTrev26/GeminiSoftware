// AI chat conversations: list and detail drawer with the full transcript and
// the AI's lead analysis (score, summary, interests, contact details).
import { api, errorMessage, session } from './api';
import { cache, CONVERSATION_STATUS, conversationStatus, loadConversations, refreshStats } from './data';
import { renderInbox } from './inbox';
import type { Conversation, ConversationSummary, Tone } from './types';
import {
  badge,
  busy,
  confirmDialog,
  esc,
  fmtDateTime,
  fmtTime,
  icon,
  openPanel,
  options,
  qs,
  statusBadge,
  timeAgo,
  toast,
  whatsappUrl,
} from './ui';

const visitor = (c: { visitorName?: string | null; visitorCompany?: string | null }) =>
  c.visitorName?.trim() || c.visitorCompany?.trim() || 'Visitante anónimo';

const contactLine = (c: ConversationSummary) =>
  [c.visitorPhone || c.visitorEmail, c.visitorInterest].filter(Boolean).join(' · ') || 'Sin datos de contacto';

/** "Sitio web" → "sitio web", but "UI/UX" stays as it is. */
const lowerFirst = (text: string) => (/^\p{Lu}\p{Ll}/u.test(text) ? text[0].toLowerCase() + text.slice(1) : text);

function whatsappGreeting(c: ConversationSummary): string {
  const name = c.visitorName?.trim().split(/\s+/)[0];
  const about = c.visitorInterest && c.visitorInterest !== 'Otro' ? ` sobre ${lowerFirst(c.visitorInterest)}` : '';
  return `Hola${name ? ` ${name}` : ''}, te escribimos de Gemini Software por tu consulta${about} en el chat del sitio.`;
}

function scoreTone(score: number): Tone {
  if (score >= 75) return 'hot';
  if (score >= 40) return 'warn';
  return 'neutral';
}

const scoreBadge = (score?: number | null) =>
  typeof score === 'number' ? badge(`${score}`, scoreTone(score), true) : '<span class="muted">—</span>';

export function render(root: HTMLElement, param?: string): void {
  renderInbox<ConversationSummary>(root, param, {
    key: 'conversations',
    title: 'Conversaciones',
    subtitle: 'Chats de visitantes con el asistente de IA del sitio, con su análisis de interés',
    colsClass: 'cols-conversations',
    head: ['Visitante', 'Resumen de la IA', 'Puntuación', 'Estado', 'Actividad'],
    searchPlaceholder: 'Buscar por nombre, teléfono, interés o mensaje',
    statuses: CONVERSATION_STATUS,
    normalize: conversationStatus,
    get: () => cache.conversations,
    load: loadConversations,
    isUnread: (c) => conversationStatus(c.status) === 'HOT_LEAD',
    searchFields: (c) => [c.visitorName, c.visitorCompany, c.visitorEmail, c.visitorPhone, c.visitorInterest, c.lastMessage, c.leadSummary, c.notes],
    empty: { icon: 'chat', title: 'Aún no hay conversaciones', text: 'Los chats con el asistente del sitio aparecerán aquí.' },
    row: (c) => `
      <div class="row__cell row__lead">
        <div class="row__title truncate">${esc(visitor(c))}</div>
        <div class="row__sub truncate">${esc(contactLine(c))}</div>
      </div>
      <div class="row__cell row__sub clamp-2">${esc(c.leadSummary || c.lastMessage || 'Sin mensajes')}</div>
      <div class="row__cell hide-sm" title="Puntuación de interés (0-100)">${scoreBadge(c.leadScore)}</div>
      <div class="row__side">${statusBadge(CONVERSATION_STATUS[conversationStatus(c.status)])}</div>
      <div class="row__cell row__sub cell-right">${esc(timeAgo(c.lastMessageAt || c.updatedAt || c.createdAt))}</div>`,
    open: openConversation,
  });
}

/** Escaped message text with the assistant's **bold** markers rendered. */
const messageHtml = (text: string): string => esc(text).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');

function openConversation(summary: ConversationSummary, repaint: () => void): void {
  const status = conversationStatus(summary.status);
  let dirty = false;

  const contactButtons = [
    summary.visitorEmail
      ? `<a class="btn btn--primary btn--sm" href="mailto:${esc(summary.visitorEmail)}">${icon('mail', 'ico--sm')}Escribir por correo</a>`
      : '',
    summary.visitorPhone
      ? `<a class="btn btn--ghost btn--sm" href="${esc(whatsappUrl(summary.visitorPhone, whatsappGreeting(summary)))}" target="_blank" rel="noopener">${icon('chat', 'ico--sm')}WhatsApp</a>
         <a class="btn btn--ghost btn--sm" href="tel:${esc(summary.visitorPhone.replace(/[^\d+]/g, ''))}">${icon('phone', 'ico--sm')}Llamar</a>`
      : '',
  ].join('');

  const details = [
    ['Nombre', summary.visitorName],
    ['Empresa', summary.visitorCompany],
    ['Correo', summary.visitorEmail],
    ['Teléfono', summary.visitorPhone],
    ['Le interesa', summary.visitorInterest],
    ['Formulario del chat', summary.intakeAt ? fmtDateTime(summary.intakeAt) : null],
    ['Página de origen', summary.source],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>`)
    .join('');

  const analysis =
    summary.leadSummary || typeof summary.leadScore === 'number' || summary.interests?.length
      ? `<section>
          <h3>Análisis de la IA</h3>
          <div class="manage" style="gap:10px">
            ${typeof summary.leadScore === 'number' ? `<div class="toggle-row"><div><strong>Puntuación de interés</strong><small>0 = solo curiosidad · 100 = listo para contratar</small></div>${scoreBadge(summary.leadScore)}</div>` : ''}
            ${summary.leadSummary ? `<p>${esc(summary.leadSummary)}</p>` : ''}
            ${summary.interests?.length ? `<div class="stack">${summary.interests.map((item) => badge(item, 'info', true)).join('')}</div>` : ''}
          </div>
        </section>`
      : '';

  const html = `
  <form class="panel" novalidate aria-labelledby="cv-title">
    <header class="panel__head">
      <div style="min-width:0">
        <h2 id="cv-title" class="truncate">${esc(visitor(summary))}</h2>
        <p class="truncate">Iniciada el ${esc(fmtDateTime(summary.createdAt))}</p>
      </div>
      <button type="button" class="icon-btn" data-close aria-label="Cerrar">${icon('x')}</button>
    </header>
    <div class="panel__body">
      <div class="detail">
        ${contactButtons ? `<div class="actions-row">${contactButtons}</div>` : ''}
        ${analysis}
        ${details ? `<section><h3>Datos del visitante</h3><dl class="dl">${details}</dl></section>` : ''}
        <section>
          <h3>Conversación · ${esc(summary.messageCount)} mensajes</h3>
          <div class="chat" data-chat><div class="quill-loading" style="border:0;background:transparent"><span class="spinner"></span>Cargando mensajes…</div></div>
        </section>
        <section class="manage">
          <div class="field">
            <label class="label" for="cv-status">Estado</label>
            <select class="select" id="cv-status" name="status">${options(
              Object.entries(CONVERSATION_STATUS).map(([key, def]): [string, string] => [key, def.label]),
              status,
            )}</select>
            <p class="hint">La IA sube el estado sola (Activa → Lead potencial → Lead caliente). Convertida y Cerrada solo las asigna una persona.</p>
          </div>
          <div class="field">
            <label class="label" for="cv-notes">Notas internas</label>
            <textarea class="textarea" id="cv-notes" name="notes" rows="3" maxlength="2000" placeholder="Qué busca, cómo dar seguimiento…">${esc(summary.notes)}</textarea>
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

  const chat = qs('[data-chat]', form);
  const loadMessages = async () => {
    try {
      const res = await api<{ data: Conversation }>(`/ai/conversations/${summary.id}`);
      if (!panel.isOpen) return;
      const messages = (res.data.messages ?? []).filter((m) => m.role !== 'system');
      chat.innerHTML = messages.length
        ? messages
            .map((m) => {
              const isUser = m.role === 'user';
              const refs = (m.projects ?? [])
                .map((slug) => `<a class="badge badge--info badge--plain" href="/portfolio/${esc(slug)}" target="_blank" rel="noopener">${esc(slug)}</a>`)
                .join('');
              const canned = !isUser && m.model === 'fallback';
              return `<div class="msg${isUser ? ' msg--user' : ''}">
                <div class="msg__meta"><span>${isUser ? 'Visitante' : 'Asistente'}</span><span>${esc(fmtTime(m.createdAt))}</span>${canned ? '<span title="La IA no estaba disponible y se usó una respuesta predefinida">· respuesta automática</span>' : ''}</div>
                <div class="msg__text">${messageHtml(m.content)}</div>
                ${refs ? `<div class="msg__refs">${refs}</div>` : ''}
              </div>`;
            })
            .join('')
        : '<p class="muted">Esta conversación no tiene mensajes.</p>';
    } catch (error) {
      if (!panel.isOpen) return;
      chat.innerHTML = `<p class="muted">${esc(errorMessage(error, 'No se pudieron cargar los mensajes.'))}</p><div><button type="button" class="btn btn--ghost btn--sm" data-retry>${icon('refresh', 'ico--sm')}Reintentar</button></div>`;
    }
  };
  chat.addEventListener('click', (event) => {
    if ((event.target as Element).closest('[data-retry]')) void loadMessages();
  });
  void loadMessages();

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const restore = busy(qs<HTMLButtonElement>('[data-save]', form));
    const nextStatus = qs<HTMLSelectElement>('[name="status"]', form).value;
    const notes = qs<HTMLTextAreaElement>('[name="notes"]', form).value.trim();
    try {
      await api(`/ai/conversations/${summary.id}`, { method: 'PATCH', body: { status: nextStatus, notes } });
      summary.status = nextStatus;
      summary.notes = notes || null;
      dirty = false;
      repaint();
      refreshStats();
      toast('Conversación actualizada');
      panel.close();
    } catch (error) {
      if (panel.isOpen) {
        restore();
        toast(errorMessage(error, 'No se pudo guardar la conversación.'), 'error');
      }
    }
  });

  form.querySelector('[data-delete]')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: `¿Eliminar la conversación con ${visitor(summary)}?`,
      message: 'Se borrará el historial completo de este chat. Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar conversación',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/ai/conversations/${summary.id}`, { method: 'DELETE' });
      if (cache.conversations) {
        cache.conversations.items = cache.conversations.items.filter((c) => c.id !== summary.id);
        cache.conversations.total = Math.max(0, cache.conversations.total - 1);
      }
      repaint();
      refreshStats();
      toast('Conversación eliminada');
      panel.close();
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  });
}
