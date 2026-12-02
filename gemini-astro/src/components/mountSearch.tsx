import { createRoot } from 'react-dom/client';
import AISearch from './AISearch';

let mounted = false;

/** Mounts the search modal on first call, then just re-opens it. */
export function openSearch() {
  if (!mounted) {
    const host = document.getElementById('search-root');
    if (!host) return;
    mounted = true;
    createRoot(host).render(<AISearch defaultOpen />);
    return;
  }
  window.dispatchEvent(new CustomEvent('gemini:search-open'));
}
