import { readJson } from '../../libs/http'
import millify from 'millify'
import { formatDistanceToNow } from 'date-fns/formatDistanceToNow'
import { BadgenError, createBadgenHandler, PathArgs } from '../../libs/create-badgen-handler-next'
import { queryGitlab, restGitlab } from '../../libs/gitlab'
import { version } from '../../libs/utils'

const removeNoSignFromHexColor = (hexColor: string) => hexColor.replace('#', '')

export default createBadgenHandler({
  title: 'Gitlab',
  examples: {
    '/gitlab/stars/fdroid/fdroidclient': 'stars',
    '/gitlab/forks/inkscape/inkscape': 'forks',
    '/gitlab/issues/gitlab-org/gitlab-runner': 'issues',
    '/gitlab/open-issues/gitlab-org/gitlab-runner': 'issues',
    '/gitlab/closed-issues/gitlab-org/gitlab-runner': 'issues',
    '/gitlab/label-issues/NickBusey/HomelabOS/Bug': 'issues by label',
    '/gitlab/label-issues/NickBusey/HomelabOS/Enhancement/opened': 'open issues by label',
    '/gitlab/label-issues/NickBusey/HomelabOS/Help%20wanted/closed': 'closed issues by label',
    '/gitlab/mrs/edouardklein/falsisign': 'MRs',
    '/gitlab/open-mrs/edouardklein/falsisign': 'open MRs',
    '/gitlab/closed-mrs/edouardklein/falsisign': 'closed MRs',
    '/gitlab/merged-mrs/edouardklein/falsisign': 'merged MRs',
    '/gitlab/branches/gitlab-org%2fgitter/webapp': 'branches',
    '/gitlab/releases/AuroraOSS/AuroraStore': 'release',
    '/gitlab/release/veloren/veloren': 'latest release',
    '/gitlab/tags/commento/commento': 'tags',
    '/gitlab/contributors/graphviz/graphviz': 'contributors',
    '/gitlab/license/gitlab-org/omnibus-gitlab': 'license',
    '/gitlab/commits/cryptsetup/cryptsetup': 'commits count',
    '/gitlab/commits/cryptsetup/cryptsetup/coverity_scan': 'commits count (branch ref)',
    '/gitlab/commits/cryptsetup/cryptsetup/v2.2.2': 'commits count (tag ref)',
    '/gitlab/last-commit/gitlab-org/gitlab-development-kit': 'last commit',
    '/gitlab/last-commit/gitlab-org/gitlab-development-kit/updating-chromedriver-install-v2': 'last commit (branch ref)',
    '/gitlab/last-commit/gitlab-org/gitlab-development-kit/v0.2.5': 'last commit (tag ref)',
  },
  handlers: {
    '/gitlab/:topic<stars|forks|issues|open-issues|closed-issues>/:owner/:repo': queryHandler,
    '/gitlab/:topic<mrs|open-mrs|closed-mrs|merged-mrs|branches|releases|release|tags|license|contributors>/:owner/:repo': restHandler,
    '/gitlab/:topic<label-issues>/:owner/:repo/:label/:state?<(?:open|opened|closed)>': queryHandler,
    '/gitlab/:topic<commits|last-commit>/:owner/:repo/:ref?': restHandler,
  },
})


async function restHandler({ topic, owner, repo, ...restArgs }: PathArgs) {
  const response = await makeRestCall({ topic, owner, repo, ...restArgs })
  const body = await readJson(response)
  const { headers } = response

  const countSubjects = {
    'mrs': 'MRs',
    'closed-mrs': 'closed MRs',
    'open-mrs': 'open MRs',
    'merged-mrs': 'merged MRs',
    'commits': 'commits',
    'branches': 'branches',
    'releases': 'releases',
    'tags': 'tags',
    'contributors': 'contributors',
  }

  if (Object.hasOwn(countSubjects, topic)) {
    return {
      subject: countSubjects[topic],
      status: millify(parseInt(headers.get('x-total') || '', 10)),
      color: 'blue'
    }
  }

  switch (topic) {
    case 'last-commit':
      const lastDate = body.length && new Date(body[0].committed_date)
      const fromNow = lastDate && formatDistanceToNow(lastDate, { addSuffix: true })
      return {
        subject: 'last commit',
        status: fromNow || 'none',
        color: 'green'
      }
    case 'release':
      const [latest] = body
      if (!latest) {
        return {
          subject: 'release',
          status: 'none',
          color: 'yellow'
        }
      }
      return {
        subject: 'release',
        status: version(latest.name || latest.tag_name),
        color: 'blue'
      }
    case 'license':
      return {
        subject: 'license',
        status: body.license?.name || "no license",
        color: body.license ? 'blue' : 'grey'
      }
    default:
      return {
        subject: 'gitlab',
        status: 'unknown topic',
        color: 'grey'
      }
  }
}


async function queryHandler({ topic, owner, repo, ...restArgs }: PathArgs) {

  console.log(`Querying GitLab for topic: ${topic}, owner: ${owner}, repo: ${repo}, args:`, restArgs)
  const result = await makeQueryCall({ topic, owner, repo, ...restArgs })

  if (!result) {
    return {
      subject: 'gitlab',
      status: 'not found',
      color: 'grey'
    }
  }

  switch (topic) {
    case 'stars':
      return {
        subject: topic,
        status: millify(result.starCount),
        color: 'blue'
      }
    case 'forks':
      return {
        subject: topic,
        status: millify(result.forksCount),
        color: 'blue'
      }
    case 'issues':
      return {
        subject: topic,
        status: millify(result.issues.count),
        color: 'blue'
      }
    case 'open-issues':
      return {
        subject: 'open issues',
        status: millify(result.openIssuesCount),
        color: result.openIssuesCount === 0 ? 'green' : 'orange'
      }
    case 'closed-issues':
      return {
        subject: 'closed issues',
        status: millify(result.issues.count),
        color: 'blue'
      }
    case 'label-issues':
      return {
        subject: `${restArgs.label}`,
        status: result.label ? millify(result.issues.count) : '0',
        color: result.label ? removeNoSignFromHexColor(result.label.color) : 'gray'
      }
    default:
      return {
        subject: 'gitlab',
        status: 'unknown topic',
        color: 'grey'
      }
  }
}

const makeQueryCall = async ({ topic, owner, repo, ...restArgs }) => {
  const repoQueryBodies = {
    'stars': 'starCount',
    'forks': 'forksCount',
    'open-issues': 'openIssuesCount',
    'closed-issues': 'issues(state:closed){ count }',
    'issues': 'issues{ count }',
  }

  const variables: Record<string, string | string[]> = { fullPath: `${owner}/${repo}` }
  let variableDefinitions = '$fullPath: ID!'
  let queryBody = repoQueryBodies[topic]
  if (topic === 'label-issues') {
    const { label, state } = restArgs
    const stateFilter = state === 'open' || state === 'opened'
      ? ', state: opened'
      : state === 'closed' ? ', state: closed' : ''
    variables.label = label
    variables.labelNames = [label]
    variableDefinitions += ', $label: String!, $labelNames: [String!]!'
    queryBody = `
      issues(labelName: $labelNames${stateFilter}) { count }
      label(title: $label) { color }
    `
  }

  const query = `
  query(${variableDefinitions}) {
    project(fullPath: $fullPath) {
      ${queryBody}
    }
  }
`
  const res = await queryGitlab(query, variables)
  if (res.errors?.length) {
    throw new BadgenError({ status: 'upstream error', code: 502, message: 'GitLab GraphQL request failed' })
  }
  return res.data?.project
}

const makeRestCall = async ({ topic, owner, repo, ...restArgs }) => {
  const restPaths = {
    'mrs': `projects/${encodeURIComponent(`${owner}/${repo}`)}/merge_requests`,
    'open-mrs': `projects/${encodeURIComponent(`${owner}/${repo}`)}/merge_requests?state=opened`,
    'closed-mrs': `projects/${encodeURIComponent(`${owner}/${repo}`)}/merge_requests?state=closed`,
    'merged-mrs': `projects/${encodeURIComponent(`${owner}/${repo}`)}/merge_requests?state=merged`,
    'commits': `projects/${encodeURIComponent(`${owner}/${repo}`)}/repository/commits?${restArgs.ref ? "ref_name=" + encodeURIComponent(restArgs.ref) : ''}`,
    'last-commit': `projects/${encodeURIComponent(`${owner}/${repo}`)}/repository/commits?${restArgs.ref ? "ref_name=" + encodeURIComponent(restArgs.ref) : ''}`,
    'branches': `projects/${encodeURIComponent(`${owner}/${repo}`)}/repository/branches`,
    'tags': `projects/${encodeURIComponent(`${owner}/${repo}`)}/repository/tags`,
    'contributors': `projects/${encodeURIComponent(`${owner}/${repo}`)}/repository/contributors`,
    'releases': `projects/${encodeURIComponent(`${owner}/${repo}`)}/releases`,
    'release': `projects/${encodeURIComponent(`${owner}/${repo}`)}/releases`,
    'license': `projects/${encodeURIComponent(`${owner}/${repo}`)}?license=true`,
  }

  return restGitlab(restPaths[topic])
}
