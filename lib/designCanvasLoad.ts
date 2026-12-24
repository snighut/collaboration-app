import type { Design } from '../types';
import type { CanvasState } from './canvasReducer';
import { clearDesignCache, getDesignCache, setDesignCache } from './localCache';
import { transformFromBackendSchema } from './schemaTransform';

export function buildForkContext(
  context: Record<string, unknown> | undefined,
  forkId: string,
): Record<string, unknown> {
  const base = context && typeof context === 'object' ? { ...context } : {};
  const existingGen =
    base.generation && typeof base.generation === 'object'
      ? { ...(base.generation as Record<string, unknown>) }
      : {};
  delete existingGen.ownerId;
  delete existingGen.visibility;
  const safeRunId = `fork-${forkId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'copy'}`;
  return {
    ...base,
    generation: {
      ...existingGen,
      status: 'draft',
      runId: safeRunId,
    },
  };
}

export async function loadCanvasDesign(
  cacheKey: string,
  fetchDesign: () => Promise<{ success: boolean; data?: Design; error?: string }>,
  restoreCache = true,
  fallbackAnonymousCacheKey?: string,
): Promise<{ success: boolean; data?: CanvasState; promotedAnonymousDraft?: boolean; error?: string }> {
  // A local draft is never evidence that the current viewer may read this record.
  const result = await fetchDesign();
  if (!result.success || !result.data) return { success: false, error: result.error || 'Design unavailable.' };

  let cached = restoreCache ? getDesignCache<CanvasState>(cacheKey) : null;
  let promotedAnonymousDraft = false;
  if (
    restoreCache &&
    !cached &&
    fallbackAnonymousCacheKey &&
    fallbackAnonymousCacheKey !== cacheKey
  ) {
    const anonCached = getDesignCache<CanvasState>(fallbackAnonymousCacheKey);
    if (anonCached && anonCached.id === result.data.id) {
      cached = anonCached;
      promotedAnonymousDraft = true;
      setDesignCache(cacheKey, anonCached);
      clearDesignCache(fallbackAnonymousCacheKey);
    }
  }

  if (cached && cached.id === result.data.id) {
    const savedItems = new Map(
      transformFromBackendSchema(result.data).objects.map(item => [item.name, item]),
    );
    return {
      success: true,
      promotedAnonymousDraft,
      data: {
        ...cached,
        isPublic: result.data.isPublic,
        isOwner: result.data.isOwner,
        context: cached.context ?? (result.data.context as Record<string, unknown> | undefined),
        objects: cached.objects.map(object => {
          const saved = savedItems.get(object.name);
          return object.context === undefined && saved?.context !== undefined
            ? { ...object, context: saved.context }
            : object;
        }),
      },
    };
  }
  const design = result.data;
  return {
    success: true,
    promotedAnonymousDraft: false,
    data: {
      id: design.id,
      name: design.name || '',
      description: design.description || '',
      thumbnail: design.thumbnail || null,
      isPublic: design.isPublic,
      isOwner: design.isOwner,
      context: design.context as Record<string, unknown> | undefined,
      ...transformFromBackendSchema(design),
      x: design.data?.x || 0,
      y: design.data?.y || 0,
    },
  };
}
