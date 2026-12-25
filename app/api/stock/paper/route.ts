import { NextRequest, NextResponse } from 'next/server';

function getQuantBaseUrl(): string | null {
  const url = process.env.QUANT_SERVICE_URL?.trim();
  return url ? url.replace(/\/$/, '') : null;
}

export async function GET(request: NextRequest) {
  const baseUrl = getQuantBaseUrl();
  if (!baseUrl) {
    return NextResponse.json({ error: 'QUANT_SERVICE_URL is not configured' }, { status: 503 });
  }

  const portfolioId = request.nextUrl.searchParams.get('portfolioId')?.trim();
  const episodesOnly = request.nextUrl.searchParams.get('episodes') === 'true';

  try {
    if (episodesOnly) {
      const qs = portfolioId ? `?portfolioId=${encodeURIComponent(portfolioId)}&limit=100` : '?limit=100';
      const res = await fetch(`${baseUrl}/api/v1/quant/rl/episodes${qs}`, {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      const payload = await res.json().catch(() => ({ error: 'Invalid upstream response' }));
      return NextResponse.json(payload, { status: res.status });
    }

    if (portfolioId) {
      const [detailsRes, metricsRes] = await Promise.all([
        fetch(`${baseUrl}/api/v1/quant/paper/portfolios/${encodeURIComponent(portfolioId)}`, {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        }),
        fetch(`${baseUrl}/api/v1/quant/paper/portfolios/${encodeURIComponent(portfolioId)}/metrics`, {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        }),
      ]);

      if (!detailsRes.ok) {
        const err = await detailsRes.json().catch(() => ({ error: 'Failed to load portfolio' }));
        return NextResponse.json(err, { status: detailsRes.status });
      }

      const [details, metrics] = await Promise.all([
        detailsRes.json(),
        metricsRes.ok ? metricsRes.json() : Promise.resolve(null),
      ]);
      return NextResponse.json({ details, metrics });
    }

    const listRes = await fetch(`${baseUrl}/api/v1/quant/paper/portfolios`, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const listPayload = await listRes.json().catch(() => ({ error: 'Invalid upstream response' }));
    return NextResponse.json(listPayload, { status: listRes.status });
  } catch {
    return NextResponse.json({ error: 'Unable to reach quant-service' }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  const baseUrl = getQuantBaseUrl();
  if (!baseUrl) {
    return NextResponse.json({ error: 'QUANT_SERVICE_URL is not configured' }, { status: 503 });
  }

  try {
    const body = await request.json();
    const action = String(body?.action || '');
    const portfolioId = body?.portfolioId ? String(body.portfolioId) : '';
    const payload = body?.payload ?? {};

    let targetUrl = '';
    if (action === 'createPortfolio') {
      targetUrl = `${baseUrl}/api/v1/quant/paper/portfolios`;
    } else if (action === 'placeOrder' && portfolioId) {
      targetUrl = `${baseUrl}/api/v1/quant/paper/portfolios/${encodeURIComponent(portfolioId)}/orders`;
    } else if (action === 'runStep' && portfolioId) {
      targetUrl = `${baseUrl}/api/v1/quant/paper/portfolios/${encodeURIComponent(portfolioId)}/step`;
    } else {
      return NextResponse.json({ error: 'Unsupported paper-trading action' }, { status: 400 });
    }

    const res = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const responsePayload = await res.json().catch(() => ({ error: 'Invalid upstream response' }));
    return NextResponse.json(responsePayload, { status: res.status });
  } catch {
    return NextResponse.json({ error: 'Unable to reach quant-service' }, { status: 502 });
  }
}
