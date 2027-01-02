'use client';

import { useEffect } from 'react';

const RELOAD_STORAGE_KEY = 'nighutlabs:stale-deploy-reload-ts';
const RELOAD_COOLDOWN_MS = 30_000;

export function isStaleDeployError(value: unknown): boolean {
  const message =
    typeof value === 'string'
      ? value
      : value && typeof value === 'object' && 'message' in value && typeof (value as { message?: unknown }).message === 'string'
        ? (value as { message: string }).message
        : '';
  if (!message) return false;
  return (
    /Failed to find Server Action/i.test(message) ||
    /ChunkLoadError/i.test(message) ||
    /Loading chunk [\w-]+ failed/i.test(message)
  );
}

/**
 * Automatically recovers long-lived browser tabs (especially mobile Android/iOS tabs)
 * once after a rolling deployment rotates Next.js Server Action IDs or static chunk hashes.
 */
export function StaleDeployRecovery() {
  useEffect(() => {
    const triggerSafeReload = () => {
      try {
        const lastRaw = window.sessionStorage.getItem(RELOAD_STORAGE_KEY);
        const lastTs = lastRaw ? Number(lastRaw) : 0;
        const now = Date.now();
        if (Number.isFinite(lastTs) && now - lastTs < RELOAD_COOLDOWN_MS) {
          return;
        }
        window.sessionStorage.setItem(RELOAD_STORAGE_KEY, String(now));
      } catch {
        // Ignore storage errors and still attempt reload once.
      }
      window.location.reload();
    };

    const onError = (event: ErrorEvent) => {
      if (isStaleDeployError(event.error) || isStaleDeployError(event.message)) {
        triggerSafeReload();
      }
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      if (isStaleDeployError(event.reason)) {
        triggerSafeReload();
      }
    };

    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, []);

  return null;
}
