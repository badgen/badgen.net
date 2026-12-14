import { readText, request, requestJson } from '../../libs/http'
import { millify, version, versionColor } from '../../libs/utils'
import { createBadgenHandler, BadgenError, PathArgs } from '../../libs/create-badgen-handler-next'

const PUB_API_URL = 'https://pub.dev/api/'
const PUB_REPO_URL = 'https://pub.dev/'


export default createBadgenHandler({
  title: 'Dart pub',
  examples: {
    '/pub/v/kt_dart': 'version',
    '/pub/v/mobx': 'version',
    '/pub/license/pubx': 'license',
    '/pub/likes/firebase_core': 'likes',
    '/pub/points/rxdart': 'pub points',
    '/pub/popularity/mobx': 'popularity',
    '/pub/dm/riverpod': 'monthly downloads',
    '/pub/sdk-version/uuid': 'sdk-version',
    '/pub/dart-platform/rxdart': 'dart-platform',
    '/pub/dart-platform/google_sign_in': 'dart-platform',
    '/pub/flutter-platform/xml': 'flutter-platform'
  },
  handlers: {
    '/pub/:topic<v|version|sdk-version|likes|points|popularity|dm|dart-platform|flutter-platform>/:pkg': apiHandler,
    '/pub/:topic<license>/:pkg': licenseHandler
  }
})

async function apiHandler ({ topic, pkg }: PathArgs) {
  const headers = { accept: 'application/vnd.pub.v2+json' }
  const requestOptions = { baseUrl:  PUB_API_URL, headers }

  switch (topic) {
    case 'v':
    case 'version': {
      const { latest: info } = await requestJson<any>(`packages/${pkg}`, requestOptions)
      return {
        subject: 'pub',
        status: version(info.version),
        color: versionColor(info.version)
      }
    }
    case 'sdk-version':
      const { latest: info } = await requestJson<any>(`packages/${pkg}`, requestOptions)
      const sdkVersion = info.pubspec?.environment?.sdk || 'unknown'
      return {
        subject: 'dart sdk',
        status: version(sdkVersion),
        color: versionColor(sdkVersion)
      }
    case 'likes': {
      const { likeCount } = await requestJson<any>(`packages/${pkg}/score`, requestOptions)
      return {
        subject: 'likes',
        status: millify(likeCount),
        color: 'green'
      }
    }
    case 'points': {
      const {
        grantedPoints,
        maxPoints
      } = await requestJson<any>(`packages/${pkg}/score`, requestOptions)
      return {
        subject: 'points',
        status: `${grantedPoints}/${maxPoints}`,
        color: 'green'
      }
    }
    case 'popularity': {
      const { popularityScore } = await requestJson<any>(`packages/${pkg}/score`, requestOptions)
      const percentage = popularityScore * 100
      return {
        subject: 'popularity',
        status: `${Math.round(percentage)}%`,
        color: 'green'
      }
    }
    case 'dm': {
      const { downloadCount30Days } = await requestJson<any>(`packages/${pkg}/score`, requestOptions)
      return {
        subject: 'downloads',
        status: millify(downloadCount30Days) + '/month',
        color: 'green'
      }
    }
    case 'dart-platform': {
      const { scorecard: pubScores } = await requestJson<any>(`packages/${pkg}/metrics`, requestOptions)
      const sdk = parseTags(pubScores.panaReport.derivedTags, 'sdk').join(' | ')
      return {
        subject: 'dart',
        status: sdk || 'not supported',
        color: sdk ? 'blue' : 'grey'
      }
    }
    case 'flutter-platform': {
      const { scorecard: pubScores } = await requestJson<any>(`packages/${pkg}/metrics`, requestOptions)
      const platforms = parseTags(pubScores.panaReport.derivedTags, 'platform').join(' | ')
      return {
        subject: 'flutter',
        status: platforms || 'not supported',
        color: platforms ? 'blue' : 'grey'
      }
    }
    default:
      return {
        subject: 'pub',
        status: 'unknown topic',
        color: 'grey'
      }
  }
}

async function licenseHandler({ pkg }: PathArgs) {
  const html = await fetchPage(pkg)

  const license = html.match(/License<\/h3>\s*<p>[^>]+>([^(]+)\(/i)?.[1].trim()
  return {
    subject: 'license',
    status: license || 'unknown',
    color: 'blue'
  }
}

function parseTags(tags, group)  {
  return Array.from(tags.reduce((acc, tag) => {
    if (!tag.startsWith(`${group}:`)) return acc
    const [, name] = tag.split(':')
    const [type] = name.split('-')
    acc.add(type)
    return acc
  }, new Set()))
}

async function fetchPage(pkg: string) {
  const resp = await request(`packages/${pkg}`, { redirect: 'manual', baseUrl: PUB_REPO_URL })
  if (resp.headers.get('location')) {
    await resp.body?.cancel()
    throw new BadgenError({ status: 404 })
  }
  return readText(resp)
}
