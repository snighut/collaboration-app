import type { Design, DesignsResponse, SaveDesignPayload, SaveDesignResponse } from '../types';

function authHeaders(accessToken?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return headers;
}

export async function getDesigns(accessToken?: string): Promise<DesignsResponse> {
  try {
    const response = await fetch('/api/designs', {
      method: 'GET',
      headers: authHeaders(accessToken),
      cache: 'no-store',
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.success) {
      return {
        success: false,
        data: [],
        total: 0,
        error: payload?.error || `Failed to fetch designs (${response.status})`,
      };
    }
    return {
      success: true,
      data: Array.isArray(payload.data) ? payload.data : [],
      total: typeof payload.total === 'number' ? payload.total : 0,
    };
  } catch (error) {
    return {
      success: false,
      data: [],
      total: 0,
      error: error instanceof Error ? error.message : 'Failed to fetch designs',
    };
  }
}

export async function getDesign(
  id: string,
  accessToken?: string,
): Promise<{ success: boolean; data?: Design; error?: string }> {
  try {
    const response = await fetch(`/api/designs/${encodeURIComponent(id)}`, {
      method: 'GET',
      headers: authHeaders(accessToken),
      cache: 'no-store',
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.success) {
      return {
        success: false,
        error: payload?.error || `API error on getDesign: ${response.status} ${response.statusText}`,
      };
    }
    return { success: true, data: payload.data };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

export async function saveDesign(
  payload: SaveDesignPayload,
  id: string,
  accessToken?: string,
): Promise<SaveDesignResponse> {
  if (!accessToken) {
    return { success: false, error: 'Unauthorized: No access token provided.' };
  }
  if (!id) {
    return { success: false, error: 'Design ID is required for saving.' };
  }
  try {
    const response = await fetch(`/api/designs/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: authHeaders(accessToken),
      body: JSON.stringify(payload),
      cache: 'no-store',
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || `API error on saveDesign: ${response.status} ${response.statusText}`,
      };
    }
    return { success: true, id: data.id };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

export async function updateDesignTitle(
  designId: string,
  payload: Partial<Design>,
  accessToken?: string,
): Promise<{ success: boolean; data?: Design; error?: string }> {
  if (!accessToken) {
    return { success: false, error: 'Unauthorized: No access token provided.' };
  }
  try {
    const response = await fetch(`/api/designs/${encodeURIComponent(designId)}`, {
      method: 'PATCH',
      headers: authHeaders(accessToken),
      body: JSON.stringify(payload),
      cache: 'no-store',
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || `Failed to update design title (${response.status})`,
      };
    }
    return { success: true, data: data.data };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to update design title',
    };
  }
}

export async function deleteDesign(
  designId: string,
  accessToken?: string,
): Promise<{ success: boolean; error?: string }> {
  if (!accessToken) {
    return { success: false, error: 'Unauthorized: No access token provided.' };
  }
  try {
    const response = await fetch(`/api/designs/${encodeURIComponent(designId)}`, {
      method: 'DELETE',
      headers: authHeaders(accessToken),
      cache: 'no-store',
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || `Failed to delete design (${response.status})`,
      };
    }
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to delete design',
    };
  }
}

export async function setDesignVisibility(
  designId: string,
  visibility: 'public' | 'private',
  accessToken?: string,
): Promise<{ success: boolean; isPublic?: boolean; error?: string }> {
  if (!accessToken) {
    return { success: false, error: 'Unauthorized: No access token provided.' };
  }
  try {
    const response = await fetch(`/api/designs/${encodeURIComponent(designId)}/visibility`, {
      method: 'PATCH',
      headers: authHeaders(accessToken),
      body: JSON.stringify({ visibility }),
      cache: 'no-store',
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || `Failed to update visibility (${response.status})`,
      };
    }
    return { success: true, isPublic: Boolean(data.isPublic) };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to update visibility',
    };
  }
}
