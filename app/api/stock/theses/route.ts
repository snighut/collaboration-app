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

  const qs = request.nextUrl.searchParams.toString();
  const target = `${baseUrl}/api/v1/quant/theses${qs ? `?${qs}` : ''}`;

  try {
    const response = await fetch(target, {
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
    const response = await fetch(`${baseUrl}/api/v1/quant/theses`, {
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

  const id = (request.nextUrl.searchParams.get('id') ?? '').trim();
  if (!id) {
    return NextResponse.json({ error: 'Missing thesis id' }, { status: 400 });
  }

  try {
    const response = await fetch(`${baseUrl}/api/v1/quant/theses/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Accept: 'application/json' },
    });
    const payload = await response.json().catch(() => ({ error: 'Invalid upstream response' }));
    return NextResponse.json(payload, { status: response.status });
  } catch {
    return NextResponse.json({ error: 'Unable to reach quant-service' }, { status: 502 });
  }
}
