/** @type {import('next').NextConfig} */

const { withSentryConfig } = require('@sentry/nextjs/config')

const nextConfig = {
  reactStrictMode: true,

  async rewrites() {
    const badgeApis = [
      '/static',
      '/github',
      '/gitlab',
      '/codeberg',
      '/https',
      '/memo',
      // registry
      '/amo',
      '/npm',
      '/crates',
      '/winget',
      '/docker',
      '/open-vsx',
      '/chrome-web-store',
      '/edge-addons',
      '/vs-marketplace',
      '/hackage',
      '/ppm',
      '/pub',
      '/pypi',
      '/rubygems',
      '/homebrew',
      '/nuget',
      '/packagist',
      '/melpa',
      '/maven',
      '/cocoapods',
      '/haxelib',
      '/opam',
      '/cpan',
      '/cran',
      '/ctan',
      '/dub',
      '/elm-package',
      '/scoop',
      '/f-droid',
      '/shards',
      '/wapm',
      '/snapcraft',
      // analysis
      '/bundlephobia',
      '/bundlejs',
      '/packagephobia',
      '/codeclimate',
      '/codecov',
      '/coveralls',
      '/codacy',
      '/deepscan',
      '/snyk',
      '/badgesize',
      '/uptime-robot',
      '/travis',
      '/circleci',
      '/appveyor',
      '/azure-pipelines',
      '/jenkins',
      '/dependabot',
      '/jsdelivr',
      '/xo',
      // social network
      '/discord',
      '/matrix',
      '/runkit',
      '/peertube',
      '/devrant',
      '/reddit',
      '/mastodon',
      '/keybase',
      // utilities
      '/liberapay',
      '/opencollective',
      '/tidelift',
      '/email',
      // discontinued
      '/apm',
      '/lgtm',
      '/david',
      '/twitter',
    ]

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
