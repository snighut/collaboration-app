import type { Design } from '../types';
import type { CanvasState } from './canvasReducer';
import { getDesignCache } from './localCache';
import { transformFromBackendSchema } from './schemaTransform';

export async function loadCanvasDesign(
  cacheKey: string,
  fetchDesign: () => Promise<{ success: boolean; data?: Design; error?: string }>,
  restoreCache = true,
): Promise<{ success: boolean; data?: CanvasState; error?: string }> {
  // A local draft is never evidence that the current viewer may read this record.
  const result = await fetchDesign();
  if (!result.success || !result.data) return { success: false, error: result.error || 'Design unavailable.' };
  const cached = restoreCache && result.data.isOwner !== false ? getDesignCache<CanvasState>(cacheKey) : null;
  if (cached && cached.id === result.data.id) {
    const savedItems = new Map(
      transformFromBackendSchema(result.data).objects.map(item => [item.name, item]),
    );
    return {
      success: true,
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
