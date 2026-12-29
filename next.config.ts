import { dirname } from 'path';
import { fileURLToPath } from 'url';
import type { NextConfig } from 'next';

const projectRoot = dirname(fileURLToPath(import.meta.url));

const noIndexHeader = {
  key: 'X-Robots-Tag',
  value: 'noindex, nofollow, noarchive',
};

const noIndexRoutes = [
  '/_mobile-testflight-qr-a7f42c9d13e84b6a/:path*',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/dashboard/:path*',
  '/profile',
  '/settings',
  '/admin',
  '/events/create',
  '/events/create/:path*',
  '/events/new',
  '/events/new/:path*',
  '/events/:id/edit',
  '/events/:id/preview',
  '/events/preview/:path*',
  '/events/published',
  '/checkout/:path*',
  '/auth/:path*',
  '/invitations/:path*',
  '/check-in/:path*',
  '/gift/:path*',
  '/embed/:path*',
];

const nextConfig: NextConfig = {
  turbopack: {
    root: projectRoot,
  },
  experimental: {
    agentUpgrade: 'security',
  },
  // Keep old image links working without shipping duplicate files.
  async rewrites() {
    return [
      { source: '/logos/HT-icon.png', destination: '/images/HT-icon.png' },
      { source: '/images/ht-logo.png', destination: '/logos/ht-logo.png' },
      { source: '/images/HT%20Logo-ticketcoloured.png', destination: '/logos/ht-logo.png' },
      { source: '/logos/HT%20Logo-ticketcoloured.png', destination: '/logos/ht-logo.png' },
    ];
  },
  async redirects() {
    return [
      {
        source: '/events/marriage-through-the-season',
        destination: '/events/marriage-through-the-seasons',
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      { source: '/:path*', headers: [{ key: 'Referrer-Policy', value: 'strict-origin' }] },
      ...noIndexRoutes.map((source) => ({ source, headers: [noIndexHeader] })),
    ];
  },
  images: {
    // Vercel can reject uncached image transforms even when the original is available.
    unoptimized: true,
  },
};

export default nextConfig;
