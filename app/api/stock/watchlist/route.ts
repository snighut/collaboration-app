import { NextRequest, NextResponse } from 'next/server';

const SYMBOL_REGEX = /^[A-Z0-9.\-^]{1,12}$/;

function getQuantBaseUrl(): string | null {
  const url = process.env.QUANT_SERVICE_URL?.trim();
  return url ? url.replace(/\/$/, '') : null;
}

export async function GET() {
  const baseUrl = getQuantBaseUrl();
  if (!baseUrl) {
    return NextResponse.json({ error: 'QUANT_SERVICE_URL is not configured' }, { status: 503 });
  }

  try {
    const response = await fetch(`${baseUrl}/api/v1/quant/watchlist`, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const payload = await response.json().catch(() => ({ error: 'Invalid upstream response' }));
    return NextResponse.json(payload, { status: response.status });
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
    const response = await fetch(`${baseUrl}/api/v1/quant/watchlist`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => ({ error: 'Invalid upstream response' }));
    return NextResponse.json(payload, { status: response.status });
  } catch {
    return NextResponse.json({ error: 'Unable to reach quant-service' }, { status: 502 });
  }
}

export async function DELETE(request: NextRequest) {
  const baseUrl = getQuantBaseUrl();
  if (!baseUrl) {
    return NextResponse.json({ error: 'QUANT_SERVICE_URL is not configured' }, { status: 503 });
  }

  const symbol = (request.nextUrl.searchParams.get('symbol') ?? '').trim().toUpperCase();
  if (!SYMBOL_REGEX.test(symbol)) {
    return NextResponse.json({ error: 'Invalid symbol' }, { status: 400 });
  }

  try {
    const response = await fetch(
      `${baseUrl}/api/v1/quant/watchlist/${encodeURIComponent(symbol)}`,
      {
        method: 'DELETE',
        headers: { Accept: 'application/json' },
      },
    );
    const payload = await response.json().catch(() => ({ error: 'Invalid upstream response' }));
    return NextResponse.json(payload, { status: response.status });
  } catch {
    return NextResponse.json({ error: 'Unable to reach quant-service' }, { status: 502 });
  }
}
