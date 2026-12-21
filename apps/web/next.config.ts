import path from 'node:path';
import type { NextConfig } from 'next';

/**
 * In production Caddy sends /api/* and /socket.io to Express. In development Next forwards them to
 * the local API so web and API share the origin (and the refresh cookie behaves like in production).
 */
const apiUrl = (process.env.API_URL ?? 'http://localhost:4002').replace(/\/+$/, '');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Self-contained build for the Docker image (includes the monorepo packages it uses).
  output: 'standalone',
  outputFileTracingRoot: path.resolve(process.cwd(), '../..'),
  poweredByHeader: false,
  /** Only the chat widget may be shown inside other sites. */
  async headers() {
    return [
      {
        source: '/((?!widget$).*)',
        headers: [{ key: 'Content-Security-Policy', value: "frame-ancestors 'self'" }],
      },
    ];
  },
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${apiUrl}/api/:path*` },
      { source: '/socket.io', destination: `${apiUrl}/socket.io/` },
    ];
  },
};

export default nextConfig;
