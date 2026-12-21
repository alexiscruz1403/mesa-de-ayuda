import path from 'node:path';
import type { NextConfig } from 'next';

/**
 * In production Caddy sends /api/* and /socket.io to Express. In development Next forwards them to
 * the local API so web and API share the origin (and the refresh cookie behaves like in production).
 */
const apiUrl = (process.env.API_URL ?? 'http://localhost:4002').replace(/\/+$/, '');

/**
 * Next rewrites do not proxy WebSockets, so in development the socket goes straight to the API
 * (allowed by its WEB_ORIGIN CORS). Production leaves it empty: same origin, through Caddy.
 */
const socketUrl =
  process.env.NEXT_PUBLIC_SOCKET_URL ?? (process.env.NODE_ENV === 'production' ? '' : apiUrl);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Self-contained build for the Docker image (includes the monorepo packages it uses).
  output: 'standalone',
  outputFileTracingRoot: path.resolve(process.cwd(), '../..'),
  poweredByHeader: false,
  env: { NEXT_PUBLIC_SOCKET_URL: socketUrl },
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${apiUrl}/api/:path*` },
      { source: '/socket.io', destination: `${apiUrl}/socket.io/` },
    ];
  },
};

export default nextConfig;
