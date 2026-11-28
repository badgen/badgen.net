/** @type {import('next').NextConfig} */

const { withSentryConfig } = require('@sentry/nextjs/config')
const { listed, unlisted } = require('./libs/service-registry.json')

const nextConfig = {
  reactStrictMode: true,
  output: process.env.BUILD_STANDALONE === '1' ? 'standalone' : undefined,

  async rewrites() {
    const badgeApis = [...listed, ...unlisted].map(service => `/${service}`)

    let badgeRedirects = [
      { source: '/badge/:path*', destination: '/api/static' },
      { source: '/badge', destination: '/api/static' },
    ]

    badgeRedirects = badgeRedirects
      .concat(badgeApis.map(badge => ({ source: `${badge}/:path*`, destination: `/api${badge}` }))) // badges
      .concat(badgeApis.map(badge => ({ source: badge, destination: `/api${badge}` }))) // doc pages

    return badgeRedirects
  },
}


module.exports = withSentryConfig(nextConfig, {
  org: 'badgen',
  project: 'badgen-net',
  authToken: process.env.SENTRY_AUTH_TOKEN,
  // Keep upload diagnostics visible in deployment logs.
  silent: !process.env.CI && !process.env.VERCEL,
})
