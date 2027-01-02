export const runtime = 'nodejs';

function resolveDesignServiceBase(): URL | null {
  try {
    const raw = process.env.DESIGN_SERVICE_URL || 'http://design-service:3000';
    const base = new URL(raw);
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
      return null;
    }
    return base;
  } catch {
    return null;
  }
}

export async function GET(request: Request): Promise<Response> {
  const base = resolveDesignServiceBase();
  if (!base) {
    return Response.json(
      { success: false, data: [], total: 0, error: 'Design service is not configured.' },
      { status: 503 },
    );
  }

  const authorization = request.headers.get('authorization');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (authorization && /^Bearer [^\s]+$/i.test(authorization)) {
    headers.Authorization = authorization;
  }

  const endpoint = new URL(`${base.pathname.replace(/\/$/, '')}/api/v1/designs`, base);

  try {
    let upstream = await fetch(endpoint, {
      method: 'GET',
      headers,
      cache: 'no-store',
    });

    // If a stale/expired mobile JWT was rejected with 401 on a public-capable read,
    // fall back to an anonymous public list fetch so /mydesigns never breaks on expired tabs.
    if (upstream.status === 401 && headers.Authorization) {
      upstream = await fetch(endpoint, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
      });
    }

    if (!upstream.ok) {
      return Response.json(
        {
          success: false,
          data: [],
          total: 0,
          error: `API request failed: ${upstream.statusText || upstream.status}`,
        },
        { status: upstream.status },
      );
    }

    const payload = await upstream.json();
    const designs = Array.isArray(payload?.designs)
      ? payload.designs
      : Array.isArray(payload)
        ? payload
        : [];
    const total =
      typeof payload?.total === 'number' ? payload.total : designs.length;

    return Response.json(
      { success: true, data: designs, total },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('Error proxying GET /api/designs:', error);
    return Response.json(
      {
        success: false,
        data: [],
        total: 0,
        error: error instanceof Error ? error.message : 'Failed to fetch designs',
      },
      { status: 502 },
    );
  }
}
