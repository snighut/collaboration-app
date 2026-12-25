import { NextRequest, NextResponse } from 'next/server';

const SYMBOL_REGEX = /^[A-Z0-9.\-^]{1,12}$/;

function getQuantBaseUrl(): string | null {
  const url = process.env.QUANT_SERVICE_URL?.trim();
  return url ? url.replace(/\/$/, '') : null;
}

export async function GET(request: NextRequest) {
  const baseUrl = getQuantBaseUrl();
  if (!baseUrl) {
    return NextResponse.json(
      { error: 'QUANT_SERVICE_URL is not configured' },
      { status: 503 },
    );
  }

  const symbolsParam = request.nextUrl.searchParams.get('symbols') ?? '';
  const symbols = symbolsParam
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter((s) => SYMBOL_REGEX.test(s));

  if (symbols.length === 0) {
    return NextResponse.json({ error: 'No valid symbols provided' }, { status: 400 });
  }

  const uniqueSymbols = [...new Set(symbols)].slice(0, 20);
  const sortBy = request.nextUrl.searchParams.get('sortBy') ?? 'score';
  const sortOrder = request.nextUrl.searchParams.get('sortOrder') ?? 'desc';
  const includeIntraday = request.nextUrl.searchParams.get('includeIntraday') ?? 'true';
  const includeOptionsFlow = request.nextUrl.searchParams.get('includeOptionsFlow') ?? 'false';

  const qs = new URLSearchParams({
    symbols: uniqueSymbols.join(','),
    sortBy,
    sortOrder,
    includeIntraday,
    includeOptionsFlow,
  });

  try {
    const response = await fetch(`${baseUrl}/api/v1/quant/opportunities?${qs.toString()}`, {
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
