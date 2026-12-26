import { NextResponse } from 'next/server';

function getQuantBaseUrl(): string | null {
  const url = process.env.QUANT_SERVICE_URL?.trim();
  return url ? url.replace(/\/$/, '') : null;
}

export async function GET() {
  const baseUrl = getQuantBaseUrl();
  if (!baseUrl) {
    return NextResponse.json(
      { error: 'QUANT_SERVICE_URL is not configured' },
      { status: 503 },
    );
  }

  try {
    const response = await fetch(`${baseUrl}/api/v1/quant/macro-regime`, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const payload = await response.json().catch(() => ({ error: 'Invalid response from quant-service' }));
    return NextResponse.json(payload, { status: response.status });
  } catch {
    return NextResponse.json(
      { error: 'Unable to reach quant-service' },
      { status: 502 },
    );
  }
}
