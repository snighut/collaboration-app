import { NextRequest, NextResponse } from 'next/server';

function getQuantBaseUrl(): string | null {
  const url = process.env.QUANT_SERVICE_URL?.trim();
  return url ? url.replace(/\/$/, '') : null;
}

export async function POST(request: NextRequest) {
  const baseUrl = getQuantBaseUrl();
  if (!baseUrl) {
    return NextResponse.json({ error: 'QUANT_SERVICE_URL is not configured' }, { status: 503 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const response = await fetch(`${baseUrl}/api/v1/quant/snapshots/capture`, {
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
