import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler: true,
  // Do not advertise the framework (P7-BUG-005, OWASP Secure Headers Project).
  poweredByHeader: false,
  env: {
    NEXT_PUBLIC_TINCAN_ENABLED: (
      ['1', 'true', 'yes', 'on'].includes(String(process.env.TINCAN_ENABLED || '').trim().toLowerCase())
      && Boolean(String(process.env.TINCAN_CONTENT_ORIGIN || '').trim())
    ) ? 'true' : 'false',
  },
  async headers() {
    // HSTS is meaningful only behind the production TLS terminator.  Keeping
    // it out of local HTTP avoids a browser remembering an unusable policy.
    const hsts = process.env.NODE_ENV === 'production'
      ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]
      : [];
    // Static App Router responses contain inline hydration scripts. Next.js
    // also requires eval in development for its debugging runtime; production
    // excludes it. YouTube loads its scripts inside its own iframe.
    const isDev = process.env.NODE_ENV === 'development';
    const appCsp = [
      "default-src 'self'",
      "base-uri 'self'",
      "frame-ancestors 'self'",
      "object-src 'none'",
      `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
      "script-src-attr 'none'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https:",
      `connect-src 'self'${isDev ? ' ws: wss:' : ''}`,
      "worker-src 'self' blob:",
      "media-src 'self' blob: https:",
      "form-action 'self'",
      "frame-src 'self' https: blob:",
    ].join('; ');
    return [
      // สำหรับหน้า launch (เล่น content/video)
      {
        source: '/launch',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=*, microphone=*, gyroscope=*, accelerometer=*' },
          // ยอมให้ embed จากทุกแหล่ง
          { key: 'Content-Security-Policy', value: appCsp },
          ...hsts,
        ],
      },
      // สำหรับหน้า learn (แบบฝึก/exercise)
      {
        source: '/courses/:id/learn',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=*, microphone=*, gyroscope=*, accelerometer=*' },
          { key: 'Content-Security-Policy', value: appCsp },
          ...hsts,
        ],
      },
      // สำหรับ API
      {
        source: '/api/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          ...hsts,
        ],
      },
      // Uploaded TinCan packages must not share the application origin.
      {
        source: '/content/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: "sandbox allow-scripts allow-forms allow-popups allow-downloads; frame-ancestors 'self'; object-src 'none'; base-uri 'none'" },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
          ...hsts,
        ],
      },
      // สำหรับ routes อื่น ๆ (default)
      {
        source: '/:path((?!content(?:/|$)).*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Content-Security-Policy', value: appCsp },
          ...hsts,
        ],
      },
      // Next applies these last, overriding the app CSP for bytes uploaded by
      // users. Route-handler headers cannot replace an already-set header.
      ...[
        '/api/uploads/:path*',
        '/api/course-covers/:path*',
        '/api/books/:id/cover',
        '/api/books/:id/file',
        '/api/lesson-packages/:id/images/:path*',
        '/api/media/stream/:path*',
        '/api/admin/certificate-templates/:id/images/:path*',
        '/uploads/:path*',
      ].map((source) => ({
        source,
        headers: [
          { key: 'Content-Security-Policy', value: "default-src 'none'; sandbox" },
          ...hsts,
        ],
      })),
    ];
  },
  // Phase 7 clean-up: superseded routes answer a permanent (308) redirect.
  async redirects() {
    return [
      // The old course list (no page guard) — replaced by the new course admin.
      { source: '/admin-dashboard/learn/course/legacy', destination: '/admin-dashboard/learn/course', permanent: true },
      // Marketing migration: keep the redirects temporary until verified.
      { source: '/pricing', destination: '/', permanent: false },
      { source: '/home-courses', destination: '/courses', permanent: false },
      { source: '/my-learning', destination: '/my-courses', permanent: false },
      { source: '/learner-dashboard', destination: '/dashboard', permanent: false },
    ];
  },
  turbopack: {
    root: process.cwd(),
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '500mb',
    },
    // Large LMS packages are uploaded via multipart/form-data on API routes.
    // Next.js proxies request bodies through middleware and defaults to ~10MB.
    // Raise this limit so TinCan/iSpring zip uploads do not fail at 10MB.
    proxyClientMaxBodySize: '210mb',
  },
};

export default nextConfig;
