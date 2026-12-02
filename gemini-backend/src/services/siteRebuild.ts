// Republishes the website after content changes.
//
// Most pages of the site are prerendered at build time (home services, the
// portfolio grid's first paint, /servicios). When VERCEL_DEPLOY_HOOK_URL is
// set, edits to projects or services trigger a new Vercel build. Edits close
// together are grouped: the build starts SITE_REBUILD_DELAY_SECONDS after the
// last change. Without the variable this module does nothing.
import { config } from '../config';
import { invalidateKnowledge } from './ai/knowledge';

export const rebuildStatus = {
  enabled: Boolean(config.siteRebuild.hookUrl),
  pending: false,
  lastTriggeredAt: null as string | null,
  lastError: null as string | null,
};

let timer: NodeJS.Timeout | null = null;

export function scheduleSiteRebuild(reason: string): void {
  if (!config.siteRebuild.hookUrl) return;
  if (timer) clearTimeout(timer);
  rebuildStatus.pending = true;
  timer = setTimeout(() => void trigger(reason), config.siteRebuild.delayMs);
  timer.unref();
}

async function trigger(reason: string): Promise<void> {
  timer = null;
  try {
    const response = await fetch(config.siteRebuild.hookUrl as string, { method: 'POST', signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    rebuildStatus.lastTriggeredAt = new Date().toISOString();
    rebuildStatus.lastError = null;
    console.log(`[site] Rebuild requested (${reason})`);
  } catch (error) {
    rebuildStatus.lastError = error instanceof Error ? error.message : String(error);
    console.warn(`[site] Rebuild request failed: ${rebuildStatus.lastError}`);
  } finally {
    rebuildStatus.pending = false;
  }
}

/** On shutdown: send a rebuild that is still waiting instead of losing it. */
export async function flushSiteRebuild(): Promise<void> {
  if (!timer) return;
  clearTimeout(timer);
  await trigger('pending at shutdown');
}

/** Call after any change to published content (projects, services). */
export function contentChanged(reason: string): void {
  invalidateKnowledge();
  scheduleSiteRebuild(reason);
}
