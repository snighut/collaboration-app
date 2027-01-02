export const runtime = 'nodejs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const requestUrl = new URL(request.url);
  const host = request.headers.get('host') || requestUrl.host;
  const protocol = request.headers.get('x-forwarded-proto')?.split(',')[0].trim() || requestUrl.protocol.slice(0, -1);
  return origin === `${protocol}://${host}`;
}

function readBearerAuth(request: Request): string | null {
  const authorization = request.headers.get('authorization');
  return authorization && /^Bearer [^\s]+$/i.test(authorization) ? authorization : null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return Response.json({ success: false, error: 'Invalid design ID.' }, { status: 400 });
  }
  const base = resolveDesignServiceBase();
  if (!base) {
    return Response.json({ success: false, error: 'Design service is not configured.' }, { status: 503 });
  }

  const auth = readBearerAuth(request);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth) headers.Authorization = auth;

  const endpoint = new URL(`${base.pathname.replace(/\/$/, '')}/api/v1/designs/${id}`, base);
  try {
    let upstream = await fetch(endpoint, { method: 'GET', headers, cache: 'no-store' });
    if (upstream.status === 401 && headers.Authorization) {
      upstream = await fetch(endpoint, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
      });
    }
    if (!upstream.ok) {
      return Response.json(
        { success: false, error: `API error on getDesign: ${upstream.status} ${upstream.statusText}` },
        { status: upstream.status },
      );
    }
    const data = await upstream.json();
    return Response.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return Response.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to fetch design' },
      { status: 502 },
    );
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  if (!isSameOrigin(request)) {
    return Response.json({ success: false, error: 'Cross-origin request rejected.' }, { status: 403 });
  }
  const auth = readBearerAuth(request);
  if (!auth) {
    return Response.json({ success: false, error: 'Unauthorized: No access token provided.' }, { status: 401 });
  }
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return Response.json({ success: false, error: 'Invalid design ID.' }, { status: 400 });
  }
  const base = resolveDesignServiceBase();
  if (!base) {
    return Response.json({ success: false, error: 'Design service is not configured.' }, { status: 503 });
  }

  const endpoint = new URL(`${base.pathname.replace(/\/$/, '')}/api/v1/designs/${id}`, base);
  try {
    const bodyText = await request.text();
    const upstream = await fetch(endpoint, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: auth },
      body: bodyText,
      cache: 'no-store',
    });
    if (!upstream.ok) {
      return Response.json(
        { success: false, error: `API error on saveDesign: ${upstream.status} ${upstream.statusText}` },
        { status: upstream.status },
      );
    }
    const data = await upstream.json();
    return Response.json({ success: true, id: data?.id ?? id });
  } catch (error) {
    return Response.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to save design' },
      { status: 502 },
    );
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  if (!isSameOrigin(request)) {
    return Response.json({ success: false, error: 'Cross-origin request rejected.' }, { status: 403 });
  }
  const auth = readBearerAuth(request);
  if (!auth) {
    return Response.json({ success: false, error: 'Unauthorized: No access token provided.' }, { status: 401 });
  }
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return Response.json({ success: false, error: 'Invalid design ID.' }, { status: 400 });
  }
  const base = resolveDesignServiceBase();
  if (!base) {
    return Response.json({ success: false, error: 'Design service is not configured.' }, { status: 503 });
  }

  const endpoint = new URL(`${base.pathname.replace(/\/$/, '')}/api/v1/designs/${id}`, base);
  try {
    const bodyText = await request.text();
    const upstream = await fetch(endpoint, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: auth },
      body: bodyText,
      cache: 'no-store',
    });
    if (!upstream.ok) {
      const errorText = await upstream.text();
      return Response.json(
        { success: false, error: `API error on updateDesignTitle: ${upstream.status} ${upstream.statusText} - ${errorText}` },
        { status: upstream.status },
      );
    }
    const data = await upstream.json();
    return Response.json({ success: true, data });
  } catch (error) {
    return Response.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to update design title' },
      { status: 502 },
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  if (!isSameOrigin(request)) {
    return Response.json({ success: false, error: 'Cross-origin request rejected.' }, { status: 403 });
  }
  const auth = readBearerAuth(request);
  if (!auth) {
    return Response.json({ success: false, error: 'Unauthorized: No access token provided.' }, { status: 401 });
  }
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return Response.json({ success: false, error: 'Invalid design ID.' }, { status: 400 });
  }
  const base = resolveDesignServiceBase();
  if (!base) {
    return Response.json({ success: false, error: 'Design service is not configured.' }, { status: 503 });
  }

  const endpoint = new URL(`${base.pathname.replace(/\/$/, '')}/api/v1/designs/${id}`, base);
  try {
    const upstream = await fetch(endpoint, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Authorization: auth },
      cache: 'no-store',
    });
    if (!upstream.ok) {
      return Response.json(
        { success: false, error: `Failed to delete design: ${upstream.status} ${upstream.statusText}` },
        { status: upstream.status },
      );
    }
    return Response.json({ success: true });
  } catch (error) {
    return Response.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to delete design' },
      { status: 502 },
    );
  }
}
