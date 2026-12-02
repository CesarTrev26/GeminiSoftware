// Admin panel shell: session, navigation between sections, theme and the
// account dialogs. Each section lives in its own module.
import { api, ApiError, errorMessage, session } from './api';
import * as contacts from './contacts';
import * as conversations from './conversations';
import { cache, clearCache, loadStats } from './data';
import * as overview from './overview';
import * as projects from './projects';
import * as quotes from './quotes';
import * as services from './services';
import type { User } from './types';
import { busy, closeAllPanels, esc, icon, initials, openPanel, qs, qsa, toast } from './ui';

const ROUTES: Record<string, { title: string; render(root: HTMLElement, param?: string): void }> = {
  resumen: { title: 'Resumen', render: overview.render },
  proyectos: { title: 'Proyectos', render: projects.render },
  servicios: { title: 'Servicios', render: services.render },
  contactos: { title: 'Contactos', render: contacts.render },
  cotizaciones: { title: 'Cotizaciones', render: quotes.render },
  conversaciones: { title: 'Conversaciones', render: conversations.render },
};

const boot = qs('#boot');
const login = qs('#login');
const app = qs('#app');
const view = qs('#view');
const loginForm = qs<HTMLFormElement>('#login-form');
const loginError = qs('#login-error');

type Screen = 'boot' | 'login' | 'app';
function show(screen: Screen): void {
  boot.hidden = screen !== 'boot';
  login.hidden = screen !== 'login';
  app.hidden = screen !== 'app';
}

// ---------- Theme ----------
const root = document.documentElement;
function setTheme(theme: 'light' | 'dark', persist = true): void {
  root.dataset.theme = theme;
  if (persist) {
    try {
      localStorage.setItem('admin-theme', theme);
    } catch {
      // Storage unavailable: the choice lasts until reload
    }
  }
  const next = theme === 'dark' ? 'claro' : 'oscuro';
  for (const button of qsa('[data-action="theme"]')) {
    button.setAttribute('aria-label', `Cambiar a modo ${next}`);
    button.setAttribute('title', `Modo ${next}`);
    const label = button.querySelector('[data-theme-label]');
    if (label) label.textContent = `Modo ${next}`;
    const glyph = button.querySelector('[data-theme-icon]');
    if (glyph) glyph.innerHTML = icon(theme === 'dark' ? 'sun' : 'moon');
  }
}
setTheme(root.dataset.theme === 'dark' ? 'dark' : 'light', false);

// ---------- Navigation ----------
function route(): void {
  if (app.hidden) return;
  const [name, rawParam] = location.hash.replace(/^#/, '').split('/');
  const key = name in ROUTES ? name : 'resumen';
  let param: string | undefined;
  try {
    param = rawParam ? decodeURIComponent(rawParam) : undefined;
  } catch {
    param = undefined;
  }
  for (const link of qsa('[data-nav]')) {
    if (link.dataset.nav === key) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.title = `${ROUTES[key].title} · Admin Gemini Software`;
  // A detail link (#contactos/<id>) opens once: reloading shows the plain list
  if (rawParam || name !== key) history.replaceState(null, '', `#${key}`);
  ROUTES[key].render(view, param);
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);

function paintCounts(): void {
  const stats = cache.stats;
  const counts: Record<string, number> = {
    contacts: stats?.contacts.byStatus.NEW ?? 0,
    quotes: stats?.quotes.byStatus.NEW ?? 0,
    conversations: stats?.conversations.byStatus.HOT_LEAD ?? 0,
  };
  for (const el of qsa('[data-count]')) {
    const n = counts[el.dataset.count as string] ?? 0;
    el.textContent = n > 99 ? '99+' : String(n);
    el.hidden = n === 0;
  }
}
document.addEventListener('admin:counts', paintCounts);

// ---------- Session ----------
function enterApp(user: User): void {
  session.user = user;
  const name = user.name?.trim() || user.email;
  for (const el of qsa('[data-user-name]')) el.textContent = name;
  for (const el of qsa('[data-user-role]')) el.textContent = user.role === 'ADMIN' ? 'Administrador' : 'Editor';
  for (const el of qsa('[data-user-initials]')) el.textContent = initials(name);
  show('app');
  route();
  loadStats().catch(() => undefined);
}

function showLogin(message = ''): void {
  closeAllPanels();
  clearCache();
  view.innerHTML = '';
  loginError.hidden = !message;
  qs('span', loginError).textContent = message;
  show('login');
  const email = qs<HTMLInputElement>('#login-email');
  (email.value ? qs<HTMLInputElement>('#login-password') : email).focus();
}

async function start(): Promise<void> {
  if (!session.token) return showLogin();
  show('boot');
  qs('[data-boot-error]').hidden = true;
  qs('[data-boot-loading]').hidden = false;
  try {
    const res = await api<{ data: User }>('/auth/me');
    enterApp(res.data);
  } catch (error) {
    // 401 already sent us to the login screen through admin:unauthorized
    if (error instanceof ApiError && error.status === 401) return;
    qs('[data-boot-loading]').hidden = true;
    qs('[data-boot-error]').hidden = false;
    qs('[data-boot-message]').textContent = errorMessage(error);
  }
}

document.addEventListener('admin:unauthorized', () => {
  showLogin(app.hidden ? '' : 'Tu sesión expiró. Inicia sesión de nuevo.');
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = qs<HTMLInputElement>('#login-email').value.trim();
  const password = qs<HTMLInputElement>('#login-password').value;
  if (!email || !password) {
    loginError.hidden = false;
    qs('span', loginError).textContent = 'Escribe tu correo y tu contraseña.';
    return;
  }
  loginError.hidden = true;
  const restore = busy(qs<HTMLButtonElement>('#login-submit'), 'Entrando…');
  try {
    const res = await api<{ data: { token: string; user: User } }>('/auth/login', {
      method: 'POST',
      body: { email, password },
      anonymous: true,
    });
    session.token = res.data.token;
    qs<HTMLInputElement>('#login-password').value = '';
    enterApp(res.data.user);
  } catch (error) {
    loginError.hidden = false;
    qs('span', loginError).textContent =
      error instanceof ApiError && error.status === 401
        ? 'Correo o contraseña incorrectos.'
        : errorMessage(error, 'No se pudo iniciar sesión.');
  } finally {
    restore();
  }
});

// Show / hide password (login and the change-password dialog)
document.addEventListener('click', (event) => {
  const toggle = (event.target as Element).closest<HTMLElement>('[data-pw-toggle]');
  if (!toggle) return;
  const input = toggle.parentElement?.querySelector<HTMLInputElement>('input');
  if (!input) return;
  const visible = input.type === 'text';
  input.type = visible ? 'password' : 'text';
  toggle.setAttribute('aria-pressed', String(!visible));
  toggle.setAttribute('aria-label', visible ? 'Mostrar contraseña' : 'Ocultar contraseña');
  toggle.innerHTML = icon(visible ? 'eye' : 'eye-off');
});

function logout(): void {
  session.token = null;
  session.user = null;
  showLogin();
}

// ---------- Change password ----------
function openPasswordDialog(): void {
  const pw = (id: string, name: string, label: string, autocomplete: string) => `
    <div class="field">
      <label class="label" for="${id}">${label}</label>
      <div class="pw">
        <input class="input" id="${id}" name="${name}" type="password" required autocomplete="${autocomplete}" />
        <button type="button" class="pw__toggle" data-pw-toggle aria-pressed="false" aria-label="Mostrar contraseña">${icon('eye')}</button>
      </div>
    </div>`;
  const panel = openPanel(
    qs<HTMLDialogElement>('#modal'),
    `<form class="panel" novalidate aria-labelledby="pw-title">
      <div class="modal__body">
        <h2 id="pw-title">Cambiar contraseña</h2>
        ${pw('pw-current', 'current', 'Contraseña actual', 'current-password')}
        ${pw('pw-new', 'next', 'Nueva contraseña', 'new-password')}
        ${pw('pw-repeat', 'repeat', 'Repite la nueva contraseña', 'new-password')}
        <p class="error-text" data-error hidden></p>
      </div>
      <div class="panel__foot">
        <button type="button" class="btn btn--ghost" data-close>Cancelar</button>
        <button type="submit" class="btn btn--primary" data-save>Cambiar contraseña</button>
      </div>
    </form>`,
  );
  const form = panel.root as HTMLFormElement;
  const error = qs('[data-error]', form);
  const fail = (message: string) => {
    error.textContent = message;
    error.hidden = false;
  };
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = (name: string) => qs<HTMLInputElement>(`[name="${name}"]`, form).value;
    error.hidden = true;
    if (!value('current') || !value('next')) return fail('Completa todos los campos.');
    if (value('next').length < 8) return fail('La nueva contraseña debe tener al menos 8 caracteres.');
    if (value('next') !== value('repeat')) return fail('Las contraseñas nuevas no coinciden.');
    if (value('next') === value('current')) return fail('La nueva contraseña debe ser distinta de la actual.');
    const restore = busy(qs<HTMLButtonElement>('[data-save]', form));
    try {
      await api('/auth/password', {
        method: 'PUT',
        body: { currentPassword: value('current'), newPassword: value('next') },
        keepSessionOn401: true,
      });
      panel.close();
      toast('Contraseña actualizada');
    } catch (err) {
      restore();
      fail(err instanceof ApiError && err.status === 401 ? 'La contraseña actual no es correcta.' : errorMessage(err));
    }
  });
  qs<HTMLInputElement>('#pw-current', form).focus();
}

document.addEventListener('click', (event) => {
  const action = (event.target as Element).closest<HTMLElement>('[data-action]')?.dataset.action;
  if (action === 'logout') logout();
  else if (action === 'password') openPasswordDialog();
  else if (action === 'theme') setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
  else if (action === 'boot-retry') void start();
});

// Another tab logged out (or in): follow it
window.addEventListener('storage', (event) => {
  if (event.key !== 'token') return;
  if (!event.newValue && !app.hidden) showLogin();
  else if (event.newValue && app.hidden) void start();
});

// The year in the login footer
for (const el of qsa('[data-year]')) el.textContent = esc(new Date().getFullYear());

void start();
