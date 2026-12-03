import type { NextRequest } from 'next/server';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ fileName: string }> },
) {
  const { fileName } = await params;
  if (!/^[a-zA-Z0-9-]+\.jpg$/.test(fileName)) {
    return new Response('Not found', { status: 404 });
  }
  const baseUrl = process.env.DESIGN_SERVICE_URL || 'http://design-service:3000';
  const authorization = request.headers.get('authorization');
  const response = await fetch(`${baseUrl}/lab-thumbnails/${fileName}`, {
    headers: authorization ? { authorization } : undefined,
    cache: 'no-store',
  });
  if (!response.ok) {
    return new Response('Thumbnail unavailable', {
      status: response.status,
      headers: { 'Cache-Control': 'private, no-store', Vary: 'Authorization' },
    });
  }
  return new Response(response.body, {
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'private, no-store',
      'Vary': 'Authorization',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
