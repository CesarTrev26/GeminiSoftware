import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { API_URL, whatsappLink } from '@/lib/config';
import { CHAT_INTERESTS, readVisitor, rememberVisitor } from '@/lib/visitor';
import './overlays.css';

declare global {
  interface Window {
    gtag?: (command: string, eventName: string, params?: Record<string, unknown>) => void;
  }
}

interface ProjectRef {
  slug: string;
  title: string;
  category?: string;
}

interface ChatAction {
  type: 'link' | 'whatsapp';
  label: string;
  href: string;
}

interface Message {
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  projects?: ProjectRef[];
  actions?: ChatAction[];
  isError?: boolean;
  /** Text still arriving from the stream */
  streaming?: boolean;
  /** For errors: the visitor message to send again */
  retry?: string;
}

/** Shown above the form, before the visitor can write. */
const FORM_INTRO: Message = {
  role: 'assistant',
  content: '¡Hola! 👋 Soy el asistente de Gemini Software. Antes de empezar, cuéntame un poco de ti:',
  timestamp: new Date(),
};

/** First suggestion for each interest of the form. */
const EXAMPLES_FOR_INTEREST: Record<string, string> = {
  'Sitio web': 'Muéstrame sitios web que han hecho',
  'Tienda en línea': 'Muéstrame tiendas en línea que han hecho',
  'App móvil': 'Muéstrame apps que han desarrollado',
  'Software a medida': 'Muéstrame sistemas que han desarrollado',
  'Marketing digital': '¿Qué incluye el marketing digital?',
  'Diseño UI/UX': 'Muéstrame proyectos de diseño',
};

/** The form filled before chatting, for one session. */
interface Intake {
  sessionId: string;
  name: string;
  interest: string;
  /** Set while the API has not stored it yet (it is retried before each message) */
  pendingPhone?: string;
}

const SESSION_KEY = 'gemini_chat_session';
const INTAKE_KEY = 'gemini_chat_intake';
const TOGGLE_EVENT = 'gemini:chat-toggle';
const STATE_EVENT = 'gemini:chat-state';
const ERROR_TEXT = 'Lo siento, no pude procesar tu mensaje en este momento. Intenta de nuevo o escríbenos por WhatsApp.';

function newSessionId(): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  return `session_${random}`;
}

function getSessionId(): string {
  try {
    const stored = localStorage.getItem(SESSION_KEY);
    if (stored) return stored;
    const fresh = newSessionId();
    localStorage.setItem(SESSION_KEY, fresh);
    return fresh;
  } catch {
    // Storage can be unavailable (private mode); the chat still works for this visit.
    return newSessionId();
  }
}

function readIntake(sessionId: string): Intake | null {
  try {
    const stored = JSON.parse(localStorage.getItem(INTAKE_KEY) || 'null') as Intake | null;
    return stored?.sessionId === sessionId && typeof stored.name === 'string' && typeof stored.interest === 'string' ? stored : null;
  } catch {
    return null;
  }
}

function storeIntake(intake: Intake | null): void {
  try {
    if (intake) localStorage.setItem(INTAKE_KEY, JSON.stringify(intake));
    else localStorage.removeItem(INTAKE_KEY);
  } catch {
    // Storage unavailable: the form is asked again on the next visit
  }
}

/** "App móvil" → "app móvil", but "UI/UX" stays as it is. */
const lowerFirst = (text: string) => (/^\p{Lu}\p{Ll}/u.test(text) ? text[0].toLowerCase() + text.slice(1) : text);
const firstName = (name: string) => name.trim().split(/\s+/)[0];

function greetingFor(intake: Intake): Message {
  const interest = intake.interest === 'Otro' ? '' : ` Veo que te interesa **${lowerFirst(intake.interest)}**.`;
  return {
    role: 'assistant',
    content: `¡Mucho gusto, ${firstName(intake.name)}! 😊${interest} ¿Qué te gustaría saber? Puedo mostrarte proyectos parecidos, explicarte cómo trabajamos o ayudarte a cotizar.`,
    timestamp: new Date(),
  };
}

function suggestionsFor(intake: Intake): string[] {
  return [
    EXAMPLES_FOR_INTEREST[intake.interest] ?? 'Muéstrame proyectos del portafolio',
    '¿Cómo es el proceso de trabajo?',
    'Quiero una cotización',
  ];
}

interface IntakeResult {
  ok: boolean;
  /** The API does not have the form yet (deploy in progress) */
  unsupported?: boolean;
  message?: string;
}

async function postIntake(body: { sessionId: string; name: string; phone: string; interest: string }): Promise<IntakeResult> {
  try {
    const response = await fetch(`${API_URL}/ai/chat/intake`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    if (response.status === 404 || response.status === 405) return { ok: false, unsupported: true };
    const data = await response.json().catch(() => null);
    if (response.ok && data?.success) return { ok: true };
    return { ok: false, message: typeof data?.message === 'string' ? data.message : undefined };
  } catch {
    return { ok: false };
  }
}

const NAME_LETTERS = /\p{L}.*\p{L}/u;
const PHONE_CHARS = /^\+?[\d\s().-]+$/;
const phoneDigits = (phone: string) => phone.replace(/\D/g, '').length;

type IntakeField = 'name' | 'phone' | 'interest';

/** Name, phone and interest before the first message. */
function IntakeForm({ sessionId, onDone }: { sessionId: string; onDone: (intake: Intake) => void }) {
  const [saved] = useState(readVisitor);
  const [name, setName] = useState(saved.name ?? '');
  const [phone, setPhone] = useState(saved.phone ?? '');
  const [interest, setInterest] = useState<string>(
    (CHAT_INTERESTS as readonly string[]).includes(saved.interest ?? '') ? (saved.interest as string) : '',
  );
  const [errors, setErrors] = useState<Partial<Record<IntakeField, string>>>({});
  const [formError, setFormError] = useState('');
  const [sending, setSending] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const interestRef = useRef<HTMLFieldSetElement>(null);

  const focusField = (field: IntakeField) => {
    if (field === 'name') nameRef.current?.focus({ preventScroll: false });
    else if (field === 'phone') phoneRef.current?.focus({ preventScroll: false });
    else interestRef.current?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: false });
  };

  // When the form appears, start on the first field that still needs an answer
  // (not on touch screens, where the keyboard would cover the form)
  useEffect(() => {
    if (!window.matchMedia('(pointer: fine)').matches) return;
    const first: IntakeField = !saved.name ? 'name' : !saved.phone ? 'phone' : 'interest';
    if (first === 'interest') interestRef.current?.querySelector<HTMLInputElement>('input:checked, input')?.focus({ preventScroll: true });
    else (first === 'name' ? nameRef : phoneRef).current?.focus({ preventScroll: true });
  }, [saved]);

  const validate = (): Partial<Record<IntakeField, string>> => {
    const found: Partial<Record<IntakeField, string>> = {};
    if (!NAME_LETTERS.test(name.trim())) found.name = 'Escribe tu nombre.';
    const digits = phoneDigits(phone);
    if (!PHONE_CHARS.test(phone.trim()) || digits < 10 || digits > 15) {
      found.phone = 'Escribe 10 dígitos.';
    }
    if (!interest) found.interest = 'Elige una opción.';
    return found;
  };

  const clearError = (field: IntakeField) => setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    const found = validate();
    setErrors(found);
    setFormError('');
    const firstInvalid = (['name', 'phone', 'interest'] as IntakeField[]).find((field) => found[field]);
    if (firstInvalid) {
      focusField(firstInvalid);
      return;
    }

    const data = { sessionId, name: name.trim().replace(/\s+/g, ' '), phone: phone.trim(), interest };
    setSending(true);
    const result = await postIntake(data);
    setSending(false);
    if (!result.ok && !result.unsupported) {
      setFormError(result.message || 'No pudimos guardar tus datos. Revisa tu conexión e intenta de nuevo.');
      return;
    }
    rememberVisitor({ name: data.name, phone: data.phone, interest });
    track('chat_intake', interest);
    onDone({ sessionId, name: data.name, interest, ...(result.unsupported ? { pendingPhone: data.phone } : {}) });
  };

  const inputClass =
    'w-full rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2 text-base text-white outline-none transition-colors placeholder:text-white/35 focus:border-cyan-400/70 aria-[invalid=true]:border-red-400 aria-[invalid=true]:bg-red-500/10 sm:text-sm';
  const labelClass = 'mb-1 block text-xs font-semibold text-white/80';
  const errorText = (field: IntakeField) =>
    errors[field] ? (
      <p id={`chat-intake-${field}-error`} className="mt-1 text-[11px] leading-snug text-red-300">
        {errors[field]}
      </p>
    ) : null;

  return (
    <form onSubmit={submit} noValidate className="ovl-msg space-y-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5" aria-labelledby="chat-intake-title">
      <h3 id="chat-intake-title" className="sr-only">Tus datos para empezar</h3>
      <div className="grid grid-cols-2 gap-2.5">
        <div className="min-w-0">
          <label htmlFor="chat-intake-name" className={labelClass}>
            Nombre
          </label>
          <input
            ref={nameRef}
            id="chat-intake-name"
            name="name"
            type="text"
            autoComplete="name"
            maxLength={80}
            required
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              clearError('name');
            }}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? 'chat-intake-name-error' : undefined}
            placeholder="Tu nombre"
            className={inputClass}
          />
          {errorText('name')}
        </div>

        <div className="min-w-0">
          <label htmlFor="chat-intake-phone" className={labelClass}>
            Teléfono / WhatsApp
          </label>
          <input
            ref={phoneRef}
            id="chat-intake-phone"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            maxLength={20}
            required
            value={phone}
            onChange={(event) => {
              setPhone(event.target.value);
              clearError('phone');
            }}
            aria-invalid={errors.phone ? true : undefined}
            aria-describedby={errors.phone ? 'chat-intake-phone-error' : undefined}
            placeholder="81 1234 5678"
            className={inputClass}
          />
          {errorText('phone')}
        </div>
      </div>

      <fieldset
        ref={interestRef}
        aria-invalid={errors.interest ? true : undefined}
        aria-describedby={errors.interest ? 'chat-intake-interest-error' : undefined}
      >
        <legend className={labelClass}>¿En qué estás interesado?</legend>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {CHAT_INTERESTS.map((option) => (
            <label key={option} className="cursor-pointer">
              <input
                type="radio"
                name="interest"
                value={option}
                checked={interest === option}
                onChange={() => {
                  setInterest(option);
                  clearError('interest');
                }}
                className="peer sr-only"
              />
              <span className="inline-block rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-white/80 transition-colors hover:border-cyan-400/50 hover:text-white peer-checked:border-cyan-400 peer-checked:bg-cyan-400/20 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-cyan-400/70">
                {option}
              </span>
            </label>
          ))}
        </div>
        {errorText('interest')}
      </fieldset>

      {formError && (
        <p role="alert" className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
          {formError}
        </p>
      )}

      <button
        type="submit"
        disabled={sending}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-all hover:brightness-110 active:scale-[0.99] disabled:cursor-wait disabled:opacity-60"
      >
        {sending ? 'Guardando…' : 'Empezar a chatear'}
        {!sending && (
          <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m0 0l-6-6m6 6l-6 6" />
          </svg>
        )}
      </button>
      <p className="text-center text-[11px] leading-relaxed text-white/45">
        Solo usamos tus datos para atender tu consulta y te llamamos solo si lo pides. ¿Prefieres{' '}
        <a
          href={whatsappLink('Hola, vengo del sitio web y me gustaría más información.')}
          target="_blank"
          rel="noopener noreferrer"
          data-track="whatsapp"
          className="text-cyan-300 underline underline-offset-2"
        >
          WhatsApp
        </a>
        ?
      </p>
    </form>
  );
}

const track = (name: string, label: string) => window.gtag?.('event', name, { event_category: 'engagement', event_label: label });

/** The history endpoint may return slugs or objects; the chat endpoint returns objects. */
function toProjectRefs(value: unknown): ProjectRef[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const refs = value
    .map((item): ProjectRef | null => {
      if (typeof item === 'string') {
        return { slug: item, title: item.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) };
      }
      if (item && typeof item === 'object' && typeof (item as ProjectRef).slug === 'string') {
        const ref = item as ProjectRef;
        return { slug: ref.slug, title: ref.title || ref.slug, category: ref.category };
      }
      return null;
    })
    .filter((ref): ref is ProjectRef => ref !== null);
  return refs.length ? refs : undefined;
}

function toActions(value: unknown): ChatAction[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const actions = value.filter(
    (item): item is ChatAction =>
      !!item &&
      typeof item === 'object' &&
      typeof (item as ChatAction).label === 'string' &&
      typeof (item as ChatAction).href === 'string' &&
      /^(https:\/\/|\/)/.test((item as ChatAction).href),
  );
  return actions.length ? actions : undefined;
}

/** Only web links and paths on this site become anchors. */
const safeHref = (href: string) => (/^(https?:\/\/|\/)/.test(href) ? href : null);

/** Minimal, safe formatting for assistant replies: **bold**, [links](url), bare URLs and lists. */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\)|https?:\/\/[^\s)]+)/g).map((part, i) => {
    const key = `${keyPrefix}-${i}`;
    if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={key} className="font-semibold text-white">{part.slice(2, -2)}</strong>;
    const markdown = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    const href = markdown ? safeHref(markdown[2]) : /^https?:\/\//.test(part) ? part.replace(/[.,;:]+$/, '') : null;
    if (href) {
      const external = /^https?:\/\//.test(href) && !href.includes('geminisoftware.mx');
      return (
        <a
          key={key}
          href={href}
          {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          className="text-cyan-300 underline underline-offset-2 break-words"
        >
          {markdown ? markdown[1] : href}
        </a>
      );
    }
    return markdown ? markdown[1] : part;
  });
}

function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let items: string[] = [];
  let ordered = false;
  const flush = () => {
    if (!items.length) return;
    const List = ordered ? 'ol' : 'ul';
    blocks.push(
      <List key={`list-${blocks.length}`} className={`my-1 space-y-1 pl-5 ${ordered ? 'list-decimal' : 'list-disc'}`}>
        {items.map((item, i) => <li key={i}>{renderInline(item, `li-${blocks.length}-${i}`)}</li>)}
      </List>,
    );
    items = [];
  };
  text.split('\n').forEach((line, i) => {
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (bullet || numbered) {
      const isOrdered = Boolean(numbered);
      if (items.length && isOrdered !== ordered) flush();
      ordered = isOrdered;
      items.push((bullet ?? numbered)![1]);
      return;
    }
    flush();
    if (line.trim()) blocks.push(<p key={`p-${i}`}>{renderInline(line, `p-${i}`)}</p>);
  });
  flush();
  return <div className="space-y-1.5">{blocks}</div>;
}

interface StreamHandlers {
  onDelta(text: string): void;
}

interface ChatReply {
  message: string;
  projects?: unknown;
  actions?: unknown;
}

class HttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/**
 * Sends a message through the streaming endpoint (Server-Sent Events over a
 * POST). Throws HttpError(404) when the API does not have it yet, so the
 * caller can fall back to the JSON endpoint.
 */
async function sendStreaming(body: string, signal: AbortSignal, handlers: StreamHandlers): Promise<ChatReply> {
  const response = await fetch(`${API_URL}/ai/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body,
    signal,
  });
  const type = response.headers.get('Content-Type') ?? '';
  if (!response.ok || !type.includes('text/event-stream') || !response.body) {
    const data = await response.json().catch(() => null);
    throw new HttpError(data?.message || `HTTP ${response.status}`, response.ok ? 404 : response.status);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let final: ChatReply | null = null;
  let streamed = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary: number;
    while ((boundary = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const event = block.match(/^event: ?(.*)$/m)?.[1]?.trim();
      const raw = block.match(/^data: ?(.*)$/m)?.[1];
      if (!event || raw === undefined) continue;
      let data: Record<string, unknown> | null = null;
      try {
        data = JSON.parse(raw);
      } catch {
        continue;
      }
      if (event === 'delta' && typeof data?.text === 'string') {
        streamed += data.text;
        handlers.onDelta(data.text);
      } else if (event === 'done' && typeof data?.message === 'string') {
        final = data as unknown as ChatReply;
      } else if (event === 'error') {
        throw new HttpError(typeof data?.message === 'string' ? data.message : 'Error', 500);
      }
    }
  }
  if (final) return final;
  if (streamed) return { message: streamed };
  throw new HttpError('La respuesta se interrumpió', 502);
}

async function sendJson(body: string, signal: AbortSignal): Promise<ChatReply> {
  const response = await fetch(`${API_URL}/ai/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success || typeof data.data?.message !== 'string') {
    throw new HttpError(data?.message || `HTTP ${response.status}`, response.status);
  }
  return data.data as ChatReply;
}

// Remembers that the API has no streaming endpoint, to skip the extra request
let streamingUnavailable = false;

export default function AIChat({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [initial] = useState(() => {
    const id = getSessionId();
    return { id, intake: readIntake(id) };
  });
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [sessionId, setSessionId] = useState(initial.id);
  // null until the visitor fills the form for this session
  const [intake, setIntake] = useState<Intake | null>(initial.intake);
  const [messages, setMessages] = useState<Message[]>(() => [initial.intake ? greetingFor(initial.intake) : FORM_INTRO]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const historyLoaded = useRef(false);
  const tracked = useRef(false);
  const inFlight = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const close = useCallback(() => setIsOpen(false), []);

  useEffect(() => {
    const toggle = () => setIsOpen((open) => !open);
    window.addEventListener(TOGGLE_EVENT, toggle);
    return () => window.removeEventListener(TOGGLE_EVENT, toggle);
  }, []);

  useEffect(() => () => inFlight.current?.abort(), []);

  // Tell the launcher button about the state; lock page scroll on phones,
  // where the chat is full screen.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(STATE_EVENT, { detail: { open: isOpen } }));
    if (!isOpen) return;
    if (!tracked.current) {
      tracked.current = true;
      track('chat_opened', 'AI Chat Widget');
    }
    const fullScreen = window.matchMedia('(max-width: 639px)').matches;
    if (fullScreen) window.lockScroll?.(true);
    inputRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (fullScreen) window.lockScroll?.(false);
    };
  }, [isOpen, close]);

  // Restore the previous conversation the first time the chat opens
  useEffect(() => {
    if (!isOpen || historyLoaded.current) return;
    historyLoaded.current = true;
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch(`${API_URL}/ai/history/${encodeURIComponent(sessionId)}`, { signal: controller.signal });
        const data = await response.json().catch(() => null);
        const stored = data?.success && Array.isArray(data.data?.messages) ? data.data.messages : [];
        if (!stored.length) return;
        const restored: Message[] = stored
          .filter((m: { role?: string; content?: string }) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
          .map((m: { role: 'user' | 'assistant'; content: string; timestamp?: string; projects?: unknown }) => ({
            role: m.role,
            content: m.content,
            timestamp: m.timestamp ? new Date(m.timestamp) : new Date(),
            projects: toProjectRefs(m.projects),
          }));
        // A conversation from before the form existed: its history goes above
        // the form's intro. Otherwise keep the greeting first and anything sent
        // while the history was loading last.
        setMessages((current) =>
          current[0]?.content === FORM_INTRO.content ? [...restored, ...current] : [current[0], ...restored, ...current.slice(1)],
        );
      } catch {
        // No history is not an error worth showing.
      }
    })();
    return () => controller.abort();
  }, [isOpen, sessionId]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    if (intake) {
      list.scrollTo({ top: list.scrollHeight, behavior: messages.some((m) => m.streaming) ? 'auto' : 'smooth' });
      return;
    }
    // The form is taller than some screens: show its start, below any restored history
    const form = formRef.current;
    if (form && messages.length > 1) {
      list.scrollTo({ top: list.scrollTop + form.getBoundingClientRect().top - list.getBoundingClientRect().top - 12 });
    }
  }, [messages, isLoading, isOpen, intake]);

  const finishIntake = (next: Intake) => {
    storeIntake(next);
    setIntake(next);
    setMessages((current) => [...current, greetingFor(next)]);
    // The composer appears with the greeting
    window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  };

  /** Stores the form if the API could not take it before (it was being deployed). */
  const savePendingIntake = async () => {
    const pending = intake;
    if (!pending?.pendingPhone) return;
    const { pendingPhone, ...saved } = pending;
    const result = await postIntake({ sessionId: pending.sessionId, name: pending.name, phone: pendingPhone, interest: pending.interest });
    if (!result.ok) return; // still unavailable: the visitor can chat anyway
    storeIntake(saved);
    setIntake((current) => (current?.sessionId === saved.sessionId ? saved : current));
  };

  /** Replaces the last message (the reply being written). */
  const updateLast = (update: (message: Message) => Message) =>
    setMessages((current) => [...current.slice(0, -1), update(current[current.length - 1])]);

  const sendMessage = async (text: string) => {
    const message = text.trim().slice(0, 2000);
    if (!message || isLoading || !intake) return;
    track('message_sent', 'AI Chat Message');
    setMessages((current) => [...current, { role: 'user', content: message, timestamp: new Date() }]);
    setInput('');
    setIsLoading(true);
    // Before the message, so the reply already knows the visitor
    await savePendingIntake();

    const controller = new AbortController();
    inFlight.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 60000);
    const body = JSON.stringify({ message, sessionId });
    let started = false;

    try {
      let reply: ChatReply;
      try {
        if (streamingUnavailable) throw new HttpError('No streaming', 404);
        reply = await sendStreaming(body, controller.signal, {
          onDelta: (delta) => {
            if (inFlight.current !== controller) return; // conversation was reset
            if (!started) {
              started = true;
              setMessages((current) => [...current, { role: 'assistant', content: delta, timestamp: new Date(), streaming: true }]);
            } else {
              updateLast((last) => ({ ...last, content: last.content + delta }));
            }
          },
        });
      } catch (error) {
        // The API in production may not have the streaming endpoint yet
        if (!started && error instanceof HttpError && (error.status === 404 || error.status === 405)) {
          streamingUnavailable = true;
          reply = await sendJson(body, controller.signal);
        } else {
          throw error;
        }
      }

      if (inFlight.current !== controller) return; // conversation was reset
      const final: Message = {
        role: 'assistant',
        content: reply.message,
        timestamp: new Date(),
        projects: toProjectRefs(reply.projects),
        actions: toActions(reply.actions),
      };
      if (started) updateLast(() => final);
      else setMessages((current) => [...current, final]);
    } catch (error) {
      if (controller.signal.aborted && inFlight.current !== controller) return; // conversation was reset
      console.error('AI Chat error:', error);
      const limited = error instanceof HttpError && error.status === 429;
      const errorMessage: Message = {
        role: 'assistant',
        content: limited ? error.message : ERROR_TEXT,
        timestamp: new Date(),
        isError: true,
        retry: limited ? undefined : message,
      };
      if (started) updateLast((last) => ({ ...last, streaming: false, content: `${last.content}\n\n${ERROR_TEXT}`, isError: true }));
      else setMessages((current) => [...current, errorMessage]);
    } finally {
      window.clearTimeout(timeout);
      if (inFlight.current === controller) {
        inFlight.current = null;
        setIsLoading(false);
        inputRef.current?.focus({ preventScroll: true });
      }
    }
  };

  const retry = (message: string) => {
    // Drop the error bubble and the visitor's previous copy of the message
    setMessages((current) => {
      const withoutError = current.slice(0, -1);
      const last = withoutError[withoutError.length - 1];
      return last?.role === 'user' && last.content === message ? withoutError.slice(0, -1) : withoutError;
    });
    void sendMessage(message);
  };

  const resetConversation = () => {
    inFlight.current?.abort();
    inFlight.current = null;
    const fresh = newSessionId();
    try {
      localStorage.setItem(SESSION_KEY, fresh);
    } catch {
      // Storage unavailable: the new id lasts for this visit
    }
    historyLoaded.current = true; // a new session has no history to load
    setSessionId(fresh);
    // The new conversation starts with the form again, filled with the last answers
    storeIntake(null);
    setIntake(null);
    setMessages([{ ...FORM_INTRO, timestamp: new Date() }]);
    setIsLoading(false);
    setInput('');
    track('chat_reset', 'AI Chat Widget');
  };

  if (!isOpen) return null;

  const hasSent = messages.some((m) => m.role === 'user');
  const showSuggestions = Boolean(intake) && !hasSent && !isLoading;
  const waitingForFirstWord = isLoading && !messages[messages.length - 1]?.streaming;

  return (
    <section id="chat-window" className="ovl-chat" role="dialog" aria-label="Asistente de Gemini Software">
      <header className="ovl-chat__header flex items-center gap-3 px-4 py-3.5">
        <span className="ovl-orb" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="font-montserrat text-[15px] font-semibold leading-tight tracking-normal text-white">Asistente Gemini AI</h2>
          <p className="flex items-center gap-1.5 text-xs text-white/70">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
            En línea
          </p>
        </div>
        {intake && hasSent && (
          <button
            type="button"
            onClick={resetConversation}
            aria-label="Nueva conversación"
            title="Nueva conversación"
            className="grid h-9 w-9 place-items-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white"
          >
            <svg className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
        )}
        <button type="button" onClick={close} aria-label="Cerrar chat" className="grid h-9 w-9 place-items-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white">
          <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </header>

      <div ref={listRef} className="ovl-scroll flex-1 overflow-y-auto px-4 py-5" data-lenis-prevent>
        <div className="space-y-4" role="log" aria-live="polite" aria-busy={isLoading}>
          {messages.map((msg, index) => {
            const mine = msg.role === 'user';
            return (
              <div key={index} className={`ovl-msg flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div className="max-w-[85%]">
                  <div
                    className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${mine ? 'ovl-bubble--user rounded-br-md text-white' : 'ovl-bubble--bot rounded-bl-md text-white/85'} ${msg.isError ? '!border-red-400/40 !text-red-200' : ''}`}
                  >
                    {mine ? <p className="whitespace-pre-wrap break-words">{msg.content}</p> : <RichText text={msg.content} />}
                    {msg.streaming && <span className="ovl-caret" aria-hidden="true" />}
                  </div>
  
                  {msg.retry && (
                    <button
                      type="button"
                      onClick={() => retry(msg.retry as string)}
                      disabled={isLoading}
                      className="mt-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/80 transition-colors hover:border-cyan-400/50 hover:bg-cyan-400/10 hover:text-white disabled:opacity-40"
                    >
                      Reintentar
                    </button>
                  )}
  
                  {msg.projects && (
                    <div className="mt-2 space-y-2">
                      {msg.projects.map((project) => (
                        <a
                          key={project.slug}
                          href={`/portfolio/${project.slug}`}
                          onClick={() => track('chat_project_click', project.slug)}
                          className="group flex items-center gap-3 rounded-xl border border-cyan-400/25 bg-cyan-400/[0.08] px-3 py-2.5 transition-colors hover:bg-cyan-400/15"
                        >
                          <span className="h-2 w-2 flex-none rounded-full bg-cyan-400 shadow-[0_0_8px_#00d3ff]" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-white">{project.title}</span>
                            {project.category && <span className="block text-[11px] text-cyan-200/80">{project.category}</span>}
                          </span>
                          <svg className="h-4 w-4 flex-none text-white/50 transition-transform group-hover:translate-x-1" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                          </svg>
                        </a>
                      ))}
                    </div>
                  )}
  
                  {msg.actions && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {msg.actions.map((action) => (
                        <a
                          key={action.href}
                          href={action.href}
                          {...(action.type === 'whatsapp' ? { target: '_blank', rel: 'noopener noreferrer', 'data-track': 'whatsapp' } : {})}
                          onClick={() => track('chat_action_click', action.label)}
                          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                            action.type === 'whatsapp'
                              ? 'bg-emerald-500/90 text-white hover:bg-emerald-500'
                              : 'bg-gradient-to-r from-cyan-400 to-blue-600 text-white hover:brightness-110'
                          }`}
                        >
                          {action.label}
                        </a>
                      ))}
                    </div>
                  )}
  
                  {!msg.streaming && (
                    <p className={`mt-1 px-1 text-[10px] text-white/35 ${mine ? 'text-right' : ''}`}>
                      {msg.timestamp.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
  
          {waitingForFirstWord && (
            <div className="ovl-msg flex justify-start" aria-label="El asistente está escribiendo">
              <div className="ovl-bubble--bot ovl-typing flex gap-1.5 rounded-2xl rounded-bl-md px-4 py-3.5">
                <span /><span /><span />
              </div>
            </div>
          )}
        </div>

        {/* Outside the live region, so screen readers do not read the form as a message */}
        {!intake && (
          <div ref={formRef} className="mt-4">
            <IntakeForm sessionId={sessionId} onDone={finishIntake} />
          </div>
        )}
      </div>

      {intake && showSuggestions && (
        <div className="flex flex-wrap gap-2 px-4 pb-3">
          {suggestionsFor(intake).map((question) => (
            <button
              key={question}
              type="button"
              onClick={() => sendMessage(question)}
              className="rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/80 transition-colors hover:border-cyan-400/50 hover:bg-cyan-400/10 hover:text-white"
            >
              {question}
            </button>
          ))}
        </div>
      )}

      {intake && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            sendMessage(input);
          }}
          className="border-t border-white/10 bg-black/20 p-3"
        >
          <div className="flex items-center gap-2 rounded-2xl border border-white/12 bg-white/[0.06] py-1.5 pl-4 pr-1.5 transition-colors focus-within:border-cyan-400/60">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Escribe tu mensaje..."
              aria-label="Mensaje"
              maxLength={2000}
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/35"
            />
            <button
              type="submit"
              disabled={!input.trim() || isLoading}
              aria-label="Enviar mensaje"
              className="grid h-9 w-9 flex-none place-items-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 text-white transition-all hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m0 0l-6-6m6 6l-6 6" />
              </svg>
            </button>
          </div>
          <p className="mt-2 text-center text-[10px] text-white/35">Impulsado por IA · Respuestas en tiempo real</p>
        </form>
      )}
    </section>
  );
}
