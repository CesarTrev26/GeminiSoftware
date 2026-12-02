// Authenticated access to the backend API.
import { API_URL } from '@/lib/config';
import type { User } from './types';

const TOKEN_KEY = 'token';
// The previous panel also wrote this key; clear it on logout
const LEGACY_TOKEN_KEY = 'adminToken';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export const session = {
  user: null as User | null,
  get token(): string | null {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set token(value: string | null) {
    try {
      if (value) {
        localStorage.setItem(TOKEN_KEY, value);
      } else {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(LEGACY_TOKEN_KEY);
      }
    } catch {
      // Storage unavailable (private mode): the session lasts until reload
    }
  },
  get isAdmin(): boolean {
    return this.user?.role === 'ADMIN';
  },
};

interface Options {
  method?: string;
  body?: unknown;
  /** Skip the Authorization header and the session-expired handling (login) */
  anonymous?: boolean;
  /** A 401 is an ordinary error (wrong current password), not an expired session */
  keepSessionOn401?: boolean;
  timeoutMs?: number;
}

type Json = Record<string, unknown>;

/**
 * Calls the API and returns the parsed JSON body. Throws ApiError with a
 * message that is safe to show to the user. A 401 on an authenticated call
 * ends the session (the shell listens for `admin:unauthorized`).
 */
export async function api<T = Json>(path: string, options: Options = {}): Promise<T> {
  const { method = 'GET', body, anonymous = false, keepSessionOn401 = false, timeoutMs = 30000 } = options;
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (!anonymous && session.token) headers.Authorization = `Bearer ${session.token}`;

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === 'TimeoutError';
    throw new ApiError(
      timedOut
        ? 'El servidor tardó demasiado en responder. Intenta de nuevo.'
        : 'No se pudo conectar con el servidor. Revisa tu conexión.',
      0,
    );
  }

  const data = (await response.json().catch(() => ({}))) as Json;
  const serverMessage =
    (typeof data.message === 'string' && data.message) || (typeof data.error === 'string' && data.error) || '';

  if (response.status === 401 && !anonymous && !keepSessionOn401) {
    session.token = null;
    session.user = null;
    document.dispatchEvent(new CustomEvent('admin:unauthorized'));
    throw new ApiError('Tu sesión expiró. Inicia sesión de nuevo.', 401);
  }
  if (response.status === 403) {
    throw new ApiError('Tu cuenta no tiene permisos para realizar esta acción.', 403);
  }
  if (response.status === 429) {
    throw new ApiError('Demasiadas solicitudes. Espera unos minutos e intenta de nuevo.', 429);
  }
  if (!response.ok || data.success === false) {
    throw new ApiError(serverMessage || `El servidor respondió con un error (${response.status}).`, response.status);
  }
  return data as T;
}

/** Uploads one image and returns its path on the backend (`/uploads/projects/…`). */
export function uploadImage(file: File, onProgress?: (fraction: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_URL}/upload`);
    if (session.token) xhr.setRequestHeader('Authorization', `Bearer ${session.token}`);
    xhr.timeout = 120000;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    };
    const fail = (message: string, status = 0) => reject(new ApiError(message, status));
    xhr.onerror = () => fail(`No se pudo subir "${file.name}". Revisa tu conexión.`);
    xhr.ontimeout = () => fail(`La subida de "${file.name}" tardó demasiado.`);
    xhr.onload = () => {
      let data: { success?: boolean; message?: string; data?: { url?: string } } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        // Non-JSON body: handled as a failure below
      }
      if (xhr.status === 401) {
        session.token = null;
        session.user = null;
        document.dispatchEvent(new CustomEvent('admin:unauthorized'));
        return fail('Tu sesión expiró. Inicia sesión de nuevo.', 401);
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.success && data.data?.url) {
        return resolve(data.data.url);
      }
      fail(data.message || `No se pudo subir "${file.name}".`, xhr.status);
    };
    const form = new FormData();
    form.append('image', file);
    xhr.send(form);
  });
}

export const errorMessage = (error: unknown, fallback = 'Ocurrió un error inesperado.'): string =>
  error instanceof ApiError ? error.message : fallback;
