import { createRoot } from 'react-dom/client';
import AIChat from './AIChat';

let mounted = false;

/** Mounts the chat window (open) on first call, then toggles it. */
export function toggleChat() {
  if (!mounted) {
    const host = document.getElementById('chat-root');
    if (!host) return;
    mounted = true;
    createRoot(host).render(<AIChat defaultOpen />);
    return;
  }
  window.dispatchEvent(new CustomEvent('gemini:chat-toggle'));
}
