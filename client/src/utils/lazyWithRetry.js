import { lazy } from 'react';

const RELOAD_STORAGE_KEY = 'financy:chunk-reload-path';

export function isChunkLoadError(error) {
  const msg = String(error?.message || error || '');
  return (
    error?.name === 'ChunkLoadError' ||
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /Loading chunk [\w-]+ failed/i.test(msg)
  );
}

/**
 * Triggers a single hard reload when a new deployment invalidates cached chunk hashes.
 * Returns true if a reload was initiated, false if already retried on this path.
 */
export function attemptSingleChunkReload(
  storage = typeof window !== 'undefined' ? window.sessionStorage : null,
  reloadFn = typeof window !== 'undefined' ? () => window.location.reload() : null,
  currentPath = typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : ''
) {
  if (!storage || !reloadFn) return false;
  try {
    const previous = storage.getItem(RELOAD_STORAGE_KEY);
    if (previous === currentPath) {
      storage.removeItem(RELOAD_STORAGE_KEY);
      return false;
    }
    storage.setItem(RELOAD_STORAGE_KEY, currentPath);
    reloadFn();
    return true;
  } catch {
    return false;
  }
}

export function clearChunkReloadFlag(
  storage = typeof window !== 'undefined' ? window.sessionStorage : null
) {
  try {
    storage?.removeItem(RELOAD_STORAGE_KEY);
  } catch {
    // Ignore storage access restrictions
  }
}

/**
 * Wraps React.lazy so stale hashed chunks after a Vercel deploy trigger a single clean reload.
 */
export function lazyWithRetry(importer, exportName) {
  return lazy(async () => {
    try {
      const mod = await importer();
      clearChunkReloadFlag();
      return exportName ? { default: mod[exportName] } : mod;
    } catch (err) {
      if (isChunkLoadError(err) && attemptSingleChunkReload()) {
        // Keep Suspense fallback mounted while browser reloads fresh index.html
        return new Promise(() => {});
      }
      throw err;
    }
  });
}

export function registerVitePreloadRecovery() {
  if (typeof window === 'undefined') return;
  window.addEventListener('vite:preloadError', (event) => {
    if (attemptSingleChunkReload()) {
      event.preventDefault();
    }
  });
}
