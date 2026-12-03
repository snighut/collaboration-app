import { isGenerationRunId } from '../../../../../../lib/designGeneration';

export const runtime = 'nodejs';
export const maxDuration = 20;
const error = (message: string, status: number) => Response.json({ message }, { status });

export async function POST(request: Request, context: { params: Promise<{ runId: string }> }): Promise<Response> {
  const origin = request.headers.get('origin');
  const requestUrl = new URL(request.url);
  const host = request.headers.get('host') || requestUrl.host;
  const protocol = request.headers.get('x-forwarded-proto')?.split(',')[0].trim() || requestUrl.protocol.slice(0, -1);
  if (origin && origin !== `${protocol}://${host}`) return error('Cross-origin cancellation is not allowed.', 403);
  const authorization = request.headers.get('authorization');
  if (!authorization || !/^Bearer [^\s]+$/i.test(authorization)) return error('Sign in to stop generation.', 401);
  const { runId } = await context.params;
  if (!isGenerationRunId(runId)) return error('Invalid generation run.', 400);
  let endpoint: URL;
  try {
    const base = new URL(process.env.LLM_SERVICE_URL || '');
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
      return error('Design generation is not configured.', 503);
    }
    endpoint = new URL(
      `${base.pathname.replace(/\/$/, '')}/api/v1/agent/generate-design/runs/${encodeURIComponent(runId)}/cancel`, base,
    );
  } catch { return error('Design generation is not configured.', 503); }
  const controller = new AbortController();
  const abort = () => controller.abort();
  request.signal.addEventListener('abort', abort, { once: true });
  if (request.signal.aborted) controller.abort();
  const timeout = setTimeout(abort, 15_000);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: authorization, Accept: 'application/json' },
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      const status = [400, 401, 403, 404, 409, 429, 503, 504].includes(response.status) ? response.status : 502;
      return error('The stop request could not be confirmed.', status);
    }
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== 'object' || !('cancelled' in payload) || payload.cancelled !== true) {
      return error('The stop request could not be confirmed.', 502);
    }
    return Response.json({ cancelled: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return error(request.signal.aborted ? 'The stop request was disconnected.' : 'The stop request could not be confirmed.',
      request.signal.aborted ? 499 : controller.signal.aborted ? 504 : 502);
  } finally {
    clearTimeout(timeout);
    request.signal.removeEventListener('abort', abort);
  }
}
