import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/design', '/mydesigns'],
        disallow: ['/api/', '/login', '/auth/'],
      },
    ],
    sitemap: 'https://nighutlabs.dev/sitemap.xml',
  };
}
