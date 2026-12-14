import { request, requestJson } from './http'

const rand = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)]

// request gitlab api v4 (graphql)
export function queryGitlab<T = any>(query: string, variables: Record<string, string | string[]>): Promise<T> {
  const token = pickGitlabToken()
  const headers = {
    authorization: token ? `Bearer ${token}` : undefined,
  }
  const json = { query, variables }
  const trustedOrigin = process.env.GITLAB_API_GRAPHQL
  const endpoint = trustedOrigin || 'https://gitlab.com/api/graphql'
  return requestJson(endpoint, { method: 'POST', json, headers, trustedOrigin })
}

export function restGitlab(path: string): Promise<Response> {
  const token = pickGitlabToken()
  const headers = {
    accept: 'application/json',
    authorization: token ? `Bearer ${token}` : undefined,
  }
  const trustedOrigin = process.env.GITLAB_API
  const baseUrl = trustedOrigin || 'https://gitlab.com/api/v4'
  return request(path, { baseUrl, headers, trustedOrigin })
}

function pickGitlabToken() {
  const { GITLAB_TOKENS } = process.env
  if (!GITLAB_TOKENS) {
    return null
  }
  const tokens = GITLAB_TOKENS.split(',').map(segment => segment.trim())
  return rand(tokens)
}
