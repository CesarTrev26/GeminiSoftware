// Overview: the headline numbers and what is waiting for an answer.
import { api, ApiError, errorMessage, session } from './api';
import {
  cache,
  CONTACT_STATUS,
  contactStatus,
  CONVERSATION_STATUS,
  conversationStatus,
  loadContacts,
  loadConversations,
  loadQuotes,
  loadStats,
  QUOTE_STATUS,
  quoteStatus,
} from './data';
import type { Stats, SystemStatus, Tone } from './types';
import { badge, busy, emptyState, esc, fmtNumber, icon, qs, statusBadge, timeAgo, toast } from './ui';

const fmtBytes = (bytes: number | null | undefined) => {
  if (bytes === null || bytes === undefined) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

/** One line of the system card: name, state badge, detail. */
const statusRow = (name: string, label: string, tone: Tone, detail: string) => `
  <li class="sys-row">
    <span class="sys-row__name">${esc(name)}</span>
    ${badge(label, tone)}
    <span class="sys-row__detail">${detail}</span>
  </li>`;

function systemRows(s: SystemStatus): string {
  const day = 24 * 60 * 60 * 1000;
  const backupAge = s.backups.latest ? Date.now() - new Date(s.backups.latest.createdAt).getTime() : Infinity;
  const aiFailing = Boolean(s.ai.lastErrorAt && (!s.ai.lastOkAt || s.ai.lastErrorAt > s.ai.lastOkAt));
  const mailFailing = Boolean(s.email.lastErrorAt && (!s.email.lastSentAt || s.email.lastErrorAt > s.email.lastSentAt));
  // A server's own disk is wiped on every deploy: production needs the bucket
  const filesAtRisk = s.uploads.storage !== 'bucket' && s.environment === 'production';

  return [
    statusRow(
      'Base de datos',
      s.database.ok ? 'Correcta' : 'Error',
      s.database.ok ? 'good' : 'bad',
      `PostgreSQL · ${esc(fmtBytes(s.database.sizeBytes))}${s.database.lastMigration ? ` · migración ${esc(s.database.lastMigration.slice(0, 8))}` : ''}`,
    ),
    statusRow(
      'Respaldos',
      !s.backups.enabled ? 'Desactivados' : !s.backups.latest ? 'Sin respaldos' : backupAge > 2 * day ? 'Atrasados' : 'Al día',
      !s.backups.enabled || !s.backups.latest ? 'warn' : backupAge > 2 * day ? 'warn' : 'good',
      s.backups.latest
        ? `Último ${esc(timeAgo(s.backups.latest.createdAt))} · ${s.backups.count} guardados (máx. ${s.backups.keep})`
        : 'Se crean a diario y antes de cada migración',
    ),
    statusRow(
      'Imágenes',
      !s.uploads.writable ? 'Sin acceso' : filesAtRisk ? 'Sin bucket' : 'Correctas',
      s.uploads.writable && !filesAtRisk ? 'good' : 'bad',
      `${fmtNumber(s.uploads.files)} archivos · ${esc(fmtBytes(s.uploads.bytes))} · ${s.uploads.storage === 'bucket' ? 'bucket de Railway' : 'carpeta local'}`,
    ),
    statusRow(
      'Correo',
      !s.email.configured ? 'Sin configurar' : mailFailing ? 'Con errores' : 'Configurado',
      !s.email.configured || mailFailing ? 'bad' : 'good',
      mailFailing
        ? `Falló ${esc(timeAgo(s.email.lastErrorAt as string))}: ${esc((s.email.lastError ?? '').slice(0, 120))}`
        : s.email.lastSentAt
          ? `Último envío ${esc(timeAgo(s.email.lastSentAt))}`
          : esc(s.email.host),
    ),
    s.site
      ? statusRow(
          'Sitio web',
          s.site.autoRebuild ? (s.site.lastError ? 'Con errores' : s.site.pending ? 'Publicando…' : 'Automático') : 'Manual',
          s.site.autoRebuild ? (s.site.lastError ? 'bad' : 'good') : 'info',
          s.site.autoRebuild
            ? s.site.lastError
              ? `No se pudo publicar: ${esc(s.site.lastError)}`
              : s.site.lastTriggeredAt
                ? `Última publicación ${esc(timeAgo(s.site.lastTriggeredAt))}`
                : 'Se republica unos minutos después de editar proyectos o servicios'
            : 'Los cambios en servicios se ven en el sitio tras el siguiente despliegue',
        )
      : '',
    statusRow(
      'Asistente IA',
      !s.ai.configured ? 'Sin clave' : aiFailing ? 'Con errores' : 'Activo',
      !s.ai.configured || aiFailing ? 'bad' : 'good',
      aiFailing
        ? `Falló ${esc(timeAgo(s.ai.lastErrorAt as string))}: ${esc((s.ai.lastError ?? '').slice(0, 140))}`
        : `${esc(s.ai.lastModel ?? s.ai.model)}${s.ai.lastOkAt ? ` · última respuesta ${esc(timeAgo(s.ai.lastOkAt))}` : ''}`,
    ),
  ].join('');
}

const plural = (n: number, one: string, many: string) => `${fmtNumber(n)} ${n === 1 ? one : many}`;

function kpis(stats: Stats | null): string {
  const tile = (href: string, iconName: string, label: string, value: number | null, note: string) => `
    <a class="card kpi" href="${href}">
      <span class="kpi__label">${icon(iconName, 'ico--sm')}${label}</span>
      <span class="kpi__value">${value === null ? '<span class="skeleton" style="width:56px;height:30px;margin:4px 0"></span>' : fmtNumber(value)}</span>
      <span class="kpi__note">${note}</span>
    </a>`;
  const s = stats;
  return [
    tile(
      '#proyectos',
      'folder',
      'Proyectos publicados',
      s ? s.projects.published : null,
      s ? `de ${fmtNumber(s.projects.total)} en total · ${plural(s.projects.featured, 'destacado', 'destacados')}` : '&nbsp;',
    ),
    tile(
      '#servicios',
      'grid',
      'Servicios publicados',
      s ? s.services.published : null,
      s ? `de ${fmtNumber(s.services.total)} en total` : '&nbsp;',
    ),
    tile(
      '#contactos',
      'mail',
      'Contactos nuevos',
      s ? (s.contacts.byStatus.NEW ?? 0) : null,
      s ? `${plural(s.contacts.total, 'mensaje', 'mensajes')} en total` : '&nbsp;',
    ),
    tile(
      '#cotizaciones',
      'doc',
      'Cotizaciones nuevas',
      s ? (s.quotes.byStatus.NEW ?? 0) : null,
      s ? `${fmtNumber(s.quotes.byStatus.REVIEWING ?? 0)} en revisión · ${fmtNumber(s.quotes.total)} en total` : '&nbsp;',
    ),
    tile(
      '#conversaciones',
      'fire',
      'Leads calientes',
      s ? (s.conversations.byStatus.HOT_LEAD ?? 0) : null,
      s ? `${plural(s.conversations.byStatus.POTENTIAL_LEAD ?? 0, 'potencial', 'potenciales')} · ${plural(s.conversations.total, 'chat', 'chats')}` : '&nbsp;',
    ),
  ].join('');
}

const mini = (href: string, title: string, sub: string, badgeHtml: string, when: string) => `
  <a class="mini" href="${href}">
    <span class="mini__title truncate">${esc(title)}</span>
    <span class="mini__sub truncate">${esc(sub)}</span>
    <span class="mini__meta">${badgeHtml}<span>${esc(timeAgo(when))}</span></span>
  </a>`;

const loadingRows = '<div class="skeleton-row"><span class="skeleton" style="width:60%"></span></div>'.repeat(3);

export function render(root: HTMLElement): void {
  const name = (session.user?.name || '').trim().split(/\s+/)[0];
  const today = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const todayLabel = today.charAt(0).toUpperCase() + today.slice(1);

  root.innerHTML = `
    <div data-view="overview">
      <header class="view-head">
        <div><h1>${name ? `Hola, ${esc(name)}` : 'Resumen'}</h1><p>${esc(todayLabel)}</p></div>
        <div class="view-head__actions">
          <a class="btn btn--ghost" href="/" target="_blank" rel="noopener">${icon('external', 'ico--sm')}Ver el sitio</a>
          <a class="btn btn--primary" href="#proyectos/nuevo">${icon('plus', 'ico--sm')}Nuevo proyecto</a>
        </div>
      </header>
      <div class="kpis" data-kpis>${kpis(cache.stats)}</div>
      <div class="overview-grid">
        <section class="card list">
          <div class="card__head"><h2>Últimos contactos</h2><a class="link" href="#contactos">Ver todos</a></div>
          <div data-contacts>${loadingRows}</div>
        </section>
        <section class="card list">
          <div class="card__head"><h2>Últimas cotizaciones</h2><a class="link" href="#cotizaciones">Ver todas</a></div>
          <div data-quotes>${loadingRows}</div>
        </section>
        <section class="card list">
          <div class="card__head"><h2>Chats por atender</h2><a class="link" href="#conversaciones">Ver todos</a></div>
          <div data-conversations>${loadingRows}</div>
        </section>
      </div>
      <section class="card list sys" data-system hidden>
        <div class="card__head">
          <h2>Estado del sistema</h2>
          ${
            session.isAdmin
              ? `<div class="view-head__actions">
                  <button type="button" class="btn btn--ghost btn--sm" data-action="test-email">${icon('mail', 'ico--sm')}Probar correo</button>
                  <button type="button" class="btn btn--ghost btn--sm" data-action="backup">${icon('download', 'ico--sm')}Crear respaldo</button>
                </div>`
              : ''
          }
        </div>
        <ul data-system-rows></ul>
        <p class="sys__foot muted" data-system-foot></p>
      </section>
    </div>`;
  const view = root.firstElementChild as HTMLElement;
  const failed = (error: unknown) => `<p class="muted" style="padding:16px 18px">${esc(errorMessage(error, 'No se pudo cargar.'))}</p>`;

  const paintContacts = () => {
    const items = cache.contacts?.items.slice(0, 5) ?? [];
    qs('[data-contacts]', view).innerHTML = items.length
      ? items
          .map((c) => mini(`#contactos/${encodeURIComponent(c.id)}`, c.name, c.message, statusBadge(CONTACT_STATUS[contactStatus(c.status)]), c.createdAt))
          .join('')
      : emptyState('mail', 'Sin mensajes todavía');
  };
  const paintQuotes = () => {
    const items = cache.quotes?.items.slice(0, 5) ?? [];
    qs('[data-quotes]', view).innerHTML = items.length
      ? items
          .map((q) =>
            mini(
              `#cotizaciones/${encodeURIComponent(q.id)}`,
              q.companyName,
              [q.platform, q.budget].filter(Boolean).join(' · ') || q.businessType,
              statusBadge(QUOTE_STATUS[quoteStatus(q.status)]),
              q.createdAt,
            ),
          )
          .join('')
      : emptyState('doc', 'Sin cotizaciones todavía');
  };
  const paintConversations = () => {
    // Leads first (hot, then potential), most recent activity first within each group
    const rank: Record<string, number> = { HOT_LEAD: 0, POTENTIAL_LEAD: 1 };
    const items = [...(cache.conversations?.items ?? [])]
      .filter((c) => conversationStatus(c.status) in rank)
      .sort((a, b) => rank[conversationStatus(a.status)] - rank[conversationStatus(b.status)])
      .slice(0, 5);
    qs('[data-conversations]', view).innerHTML = items.length
      ? items
          .map((c) =>
            mini(
              `#conversaciones/${encodeURIComponent(c.id)}`,
              c.visitorName?.trim() || 'Visitante anónimo',
              c.lastMessage || (c.visitorInterest ? `Le interesa: ${c.visitorInterest}` : 'Sin mensajes'),
              statusBadge(CONVERSATION_STATUS[conversationStatus(c.status)]),
              c.updatedAt || c.createdAt,
            ),
          )
          .join('')
      : emptyState('chat', 'Ningún lead pendiente', 'Aquí aparecen los chats marcados como lead caliente o potencial.');
  };

  if (cache.contacts) paintContacts();
  if (cache.quotes) paintQuotes();
  if (cache.conversations) paintConversations();

  const section = (load: () => Promise<unknown>, paint: () => void, selector: string) =>
    load()
      .then(() => view.isConnected && paint())
      .catch((error) => {
        if (view.isConnected) qs(selector, view).innerHTML = failed(error);
      });

  void loadStats()
    .then((stats) => {
      if (view.isConnected) qs('[data-kpis]', view).innerHTML = kpis(stats);
    })
    .catch((error) => {
      if (view.isConnected) qs('[data-kpis]', view).innerHTML = `<div class="card">${failed(error)}</div>`;
    });
  void section(loadContacts, paintContacts, '[data-contacts]');
  void section(loadQuotes, paintQuotes, '[data-quotes]');
  void section(loadConversations, paintConversations, '[data-conversations]');

  // System status (the card stays hidden on API versions without /system)
  const systemCard = qs('[data-system]', view);
  const loadSystem = async () => {
    try {
      const res = await api<{ data: SystemStatus }>('/system/status');
      if (!view.isConnected) return;
      const s = res.data;
      qs('[data-system-rows]', systemCard).innerHTML = systemRows(s);
      qs('[data-system-foot]', systemCard).textContent = `Versión ${s.version.slice(0, 12)} · en línea desde ${timeAgo(s.startedAt)}`;
      systemCard.hidden = false;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return;
      if (!view.isConnected) return;
      qs('[data-system-rows]', systemCard).innerHTML = `<li class="sys-row"><span class="muted">${esc(errorMessage(error))}</span></li>`;
      systemCard.hidden = false;
    }
  };
  void loadSystem();

  systemCard.addEventListener('click', async (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    const restore = busy(button, action === 'backup' ? 'Respaldando…' : 'Probando…');
    try {
      const res = await api<{ message?: string }>(action === 'backup' ? '/system/backup' : '/system/test-email', { method: 'POST' });
      toast(res.message || 'Listo');
      void loadSystem();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      restore();
    }
  });
}
