import type { NextConfig } from 'next';

/**
 * Die API wird über denselben Ursprung angesprochen; Weiterleitung und Content-Security-Policy (mit Nonce)
 * setzt src/proxy.ts zur Laufzeit. Hier nur statische Security-Header.
 */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
];

const config: NextConfig = {
  // Standalone-Ausgabe nur für das Container-Image (infrastructure/docker/admin-web.Dockerfile)
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: ['@boho/translations'],
  async redirects() {
    return [{ source: '/', destination: '/fr', permanent: false }];
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default config;
