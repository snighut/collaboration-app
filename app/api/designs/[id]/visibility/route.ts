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

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  if (!isSameOrigin(request)) {
    return Response.json({ success: false, error: 'Cross-origin request rejected.' }, { status: 403 });
  }
  const authorization = request.headers.get('authorization');
  if (!authorization || !/^Bearer [^\s]+$/i.test(authorization)) {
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

  let body: { visibility?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ success: false, error: 'Invalid JSON body.' }, { status: 400 });
  }
  if (body?.visibility !== 'public' && body?.visibility !== 'private') {
    return Response.json({ success: false, error: 'Visibility must be public or private.' }, { status: 400 });
  }

  const endpoint = new URL(`${base.pathname.replace(/\/$/, '')}/api/v1/designs/${id}/visibility`, base);
  try {
    const upstream = await fetch(endpoint, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: authorization },
      body: JSON.stringify({ visibility: body.visibility }),
      cache: 'no-store',
    });
    if (!upstream.ok) {
      return Response.json(
        { success: false, error: `Failed to update visibility: ${upstream.status} ${upstream.statusText}` },
        { status: upstream.status },
      );
    }
    const data = await upstream.json();
    return Response.json({ success: true, isPublic: Boolean(data?.isPublic) });
  } catch (error) {
    return Response.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to update visibility' },
      { status: 502 },
    );
  }
}
