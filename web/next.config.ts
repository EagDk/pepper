import type { NextConfig } from 'next'

// ── Why env vars are listed here ────────────────────────────────────────────
// AWS Amplify (Gen 1, Next.js SSR) does not inject environment variables into the server
// runtime: they exist at build time only. Anything the server reads at runtime is read here
// at build and compiled in. The same pattern as the Apex Console, bubs and Frustum.
//
// A new server-side env var goes here too, or it is `undefined` in production however
// correct the Amplify console looks. service.ts is `server-only`, so the service-role key
// never reaches a client bundle.
const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL ?? '',

    // Server-only.
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
  },

  cacheComponents: true,
  partialPrefetching: true,

  // Tailwind v4 runs as a Turbopack loader; there is no postcss.config.
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
}

export default nextConfig
