import { describe, expect, it, vi } from 'vitest';
import {
  attemptSingleChunkReload,
  isChunkLoadError,
} from '../utils/lazyWithRetry.js';

describe('stale chunk recovery', () => {
  it('detects dynamic import and chunk load errors', () => {
    expect(
      isChunkLoadError(new Error('Failed to fetch dynamically imported module: /assets/DashboardPage-abc.js'))
    ).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Network request failed'))).toBe(false);
  });

  it('reloads once per path and prevents infinite reload loops', () => {
    const store = new Map();
    const mockStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    };
    const reloadSpy = vi.fn();

    expect(attemptSingleChunkReload(mockStorage, reloadSpy, '/dashboard')).toBe(true);
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    // Second consecutive failure on same path stops reloading so ErrorBoundary can render
    expect(attemptSingleChunkReload(mockStorage, reloadSpy, '/dashboard')).toBe(false);
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });
});
