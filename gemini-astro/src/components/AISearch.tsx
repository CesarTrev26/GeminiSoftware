import { useCallback, useEffect, useRef, useState } from 'react';
import { API_URL } from '@/lib/config';
import './overlays.css';

interface Result {
  slug: string;
  title: string;
  category: string;
  description: string;
}

const SUGGESTIONS = ['e-commerce', 'inmobiliario', 'Next.js', 'CRM', 'React', 'Shopify'];
const OPEN_EVENT = 'gemini:search-open';

export default function AISearch({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [note, setNote] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const close = useCallback(() => setIsOpen(false), []);

  useEffect(() => {
    const open = () => setIsOpen(true);
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, []);

  // Scroll lock and focus handling while the modal is open
  useEffect(() => {
    if (!isOpen) return;
    returnFocus.current = document.activeElement as HTMLElement | null;
    window.lockScroll?.(true);
    inputRef.current?.focus();
    return () => {
      window.lockScroll?.(false);
      returnFocus.current?.focus?.({ preventScroll: true });
    };
  }, [isOpen]);

  // Debounced search. Each request aborts the previous one so a slow early
  // response can never overwrite the results of a later query.
  useEffect(() => {
    const term = query.trim();
    if (term.length < 3) {
      setResults([]);
      setNote('');
      setStatus('idle');
      return;
    }
    const controller = new AbortController();
    setStatus('loading');
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`${API_URL}/ai/search`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: term }),
          signal: controller.signal,
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.success) throw new Error(data?.message || 'search failed');
        setResults(Array.isArray(data.data?.projects) ? data.data.projects : []);
        setNote(typeof data.data?.message === 'string' ? data.data.message : '');
        setActive(0);
        setStatus('done');
      } catch (error) {
        if ((error as Error).name === 'AbortError') return;
        setResults([]);
        setStatus('error');
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'ArrowDown' && results.length) {
      event.preventDefault();
      setActive((i) => (i + 1) % results.length);
    } else if (event.key === 'ArrowUp' && results.length) {
      event.preventDefault();
      setActive((i) => (i - 1 + results.length) % results.length);
    } else if (event.key === 'Enter' && results[active] && event.target === inputRef.current) {
      window.location.href = `/portfolio/${results[active].slug}`;
    } else if (event.key === 'Tab') {
      // Keep focus inside the dialog
      const focusable = event.currentTarget.querySelectorAll<HTMLElement>('input, button, a[href]');
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!isOpen) return null;

  const term = query.trim();

  return (
    <div className="ovl-search" role="dialog" aria-modal="true" aria-label="Buscar proyectos" onKeyDown={onKeyDown}>
      <div className="ovl-backdrop" onClick={close} />
      <div className="ovl-search__panel">
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3.5 sm:px-5">
          <svg className="h-5 w-5 flex-none text-cyan-400" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.2-5.2M17 10a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Busca proyectos: e-commerce, inmobiliario, CRM..."
            aria-label="Buscar proyectos"
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent text-base text-white outline-none placeholder:text-white/35"
          />
          <button type="button" onClick={close} aria-label="Cerrar búsqueda" className="rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-medium text-white/60 transition-colors hover:text-white">
            ESC
          </button>
        </div>

        <div ref={listRef} className="ovl-scroll max-h-[min(60dvh,28rem)] overflow-y-auto p-3 sm:p-4" data-lenis-prevent aria-live="polite">
          {term.length < 3 && (
            <div className="px-2 py-8 text-center">
              <p className="mb-4 text-sm text-white/55">Escribe al menos 3 caracteres, o prueba una sugerencia:</p>
              <div className="flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      setQuery(tag);
                      inputRef.current?.focus();
                    }}
                    className="rounded-full border border-cyan-400/25 bg-cyan-400/10 px-3 py-1.5 text-xs font-medium text-cyan-300 transition-colors hover:bg-cyan-400/20"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>
          )}

          {term.length >= 3 && status === 'loading' && (
            <div className="space-y-2" aria-label="Buscando proyectos">
              {[0, 1, 2].map((i) => (
                <div key={i} className="ovl-skeleton h-[72px] rounded-2xl" style={{ animationDelay: `${i * 120}ms` }} />
              ))}
            </div>
          )}

          {status === 'error' && (
            <p className="px-2 py-10 text-center text-sm text-red-300">No pudimos completar la búsqueda. Revisa tu conexión e intenta de nuevo.</p>
          )}

          {status === 'done' && results.length === 0 && (
            <div className="px-2 py-10 text-center">
              <p className="text-sm text-white/70">{note || 'No se encontraron proyectos con esos términos.'}</p>
              <p className="mt-1 text-xs text-white/40">Intenta con otra tecnología o tipo de proyecto.</p>
            </div>
          )}

          {status === 'done' && results.length > 0 && (
            <ul className="space-y-2">
              {results.map((project, index) => (
                <li key={project.slug}>
                  <a
                    href={`/portfolio/${project.slug}`}
                    data-active={index === active}
                    onMouseEnter={() => setActive(index)}
                    className="ovl-result group flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 transition-colors data-[active=true]:border-cyan-400/50 data-[active=true]:bg-cyan-400/10"
                    style={{ animationDelay: `${index * 50}ms` }}
                  >
                    <span className="grid h-11 w-11 flex-none place-items-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-500 font-montserrat-alt text-base font-medium text-white">
                      {project.title.charAt(0).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-white">{project.title}</span>
                      <span className="block text-[11px] font-medium uppercase tracking-wider text-cyan-300/90">{project.category}</span>
                      <span className="mt-0.5 block truncate text-xs text-white/55">{project.description}</span>
                    </span>
                    <svg className="h-4 w-4 flex-none text-white/40 transition-transform group-hover:translate-x-1 group-hover:text-cyan-300" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                    </svg>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="hidden items-center justify-between border-t border-white/10 px-5 py-2.5 text-[11px] text-white/40 sm:flex">
          <span>
            <kbd className="ovl-kbd">↑</kbd> <kbd className="ovl-kbd">↓</kbd> navegar · <kbd className="ovl-kbd">Enter</kbd> abrir
          </span>
          <span>Búsqueda en el portafolio de Gemini</span>
        </div>
      </div>
    </div>
  );
}
