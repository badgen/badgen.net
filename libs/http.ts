import { publicDispatcher, UpstreamPolicyError, validateUpstreamUrl } from './public-upstream'

const MAX_REDIRECTS = 5
const DEFAULT_BODY_LIMIT = 4 * 1024 * 1024
const redirectStatuses = new Set([301, 302, 303, 307, 308])

// Own upstream defaults and status validation; services own payload parsing.
// The timeout signal stays active after headers arrive, through body consumption.
export interface RequestOptions {
  baseUrl?: string
  searchParams?: URLSearchParams | Record<string, string | number | boolean | undefined>
  headers?: Record<string, string | undefined>
  method?: 'GET' | 'POST' | 'HEAD'
  json?: unknown
  redirect?: RequestRedirect
  timeout?: number
  signal?: AbortSignal
  // Only pass an operator-configured endpoint. Its exact origin may be private.
  trustedOrigin?: string
}

export class HTTPError extends Error {
  constructor (public readonly status: number) {
    super(`Upstream HTTP ${status}`)
    this.name = 'HTTPError'
  }
}

export async function request (input: string, options: RequestOptions = {}): Promise<Response> {
  const { baseUrl, searchParams, json, timeout = 6400 } = options
  // API prefixes are directories, including when configured without a trailing slash.
  let url = new URL(baseUrl ? `${baseUrl.replace(/\/$/, '')}/${input.replace(/^\//, '')}` : input)
  const configuredOrigin = options.trustedOrigin && new URL(options.trustedOrigin).origin
  let trustedOrigin = url.origin === configuredOrigin ? configuredOrigin : undefined
  if (searchParams) {
    const params = searchParams instanceof URLSearchParams
      ? searchParams
      : new URLSearchParams(Object.entries(searchParams)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => [key, String(value)]))
    url.search = params.toString()
  }

  const headers = new Headers({
    'user-agent': 'Mozilla/5.0 (compatible; Badgen/1.0; +https://badgen.net)'
  })
  for (const [key, value] of Object.entries(options.headers || {})) {
    if (value !== undefined) headers.set(key, value)
  }
  if (json !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }

  const deadline = AbortSignal.timeout(timeout)
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline
  let method = options.method || 'GET'
  let body = json === undefined ? undefined : JSON.stringify(json)

  for (let redirects = 0; ; redirects++) {
    signal.throwIfAborted()
    const trusted = validateUpstreamUrl(url, trustedOrigin)
    const init = {
      method, headers: new Headers(headers), body, redirect: 'manual' as const, signal,
      dispatcher: trusted ? undefined : publicDispatcher,
    }
    const response = await fetch(url, init).catch(error => {
      if (error?.cause instanceof UpstreamPolicyError) throw error.cause
      throw error
    })
    // Some badge services consume 3xx headers without following the redirect.
    if (response.ok || (options.redirect === 'manual' && response.status >= 300 && response.status < 400)) return response

    const location = response.headers.get('location')
    await response.body?.cancel()
    if (!redirectStatuses.has(response.status) || location === null) throw new HTTPError(response.status)
    if (options.redirect === 'error' || redirects >= MAX_REDIRECTS) {
      throw new UpstreamPolicyError('Upstream redirect limit exceeded or redirect not permitted')
    }

    const next = new URL(location, url)
    if (next.origin !== url.origin) {
      trustedOrigin = undefined
      for (const name of ['authorization', 'cookie', 'proxy-authorization', 'host']) headers.delete(name)
    }
    if (((response.status === 301 || response.status === 302) && method === 'POST') ||
      (response.status === 303 && method !== 'HEAD')) {
      method = 'GET'
      body = undefined
      headers.delete('content-type')
      headers.delete('content-length')
    }
    url = next
  }
}

export async function requestJson<T = any> (input: string, options: RequestOptions = {}): Promise<T> {
  const response = await request(input, {
    ...options,
    headers: { accept: 'application/json', ...options.headers }
  })
  return readJson<T>(response)
}

export async function requestText (input: string, options?: RequestOptions): Promise<string> {
  return readText(await request(input, options))
}

export async function readJson<T = any> (response: Response): Promise<T> {
  return JSON.parse(await readText(response))
}

export async function readText (response: Response): Promise<string> {
  return new TextDecoder().decode(await readBody(response))
}

export async function readBody (response: Response, maxBytes = DEFAULT_BODY_LIMIT): Promise<Buffer> {
  if (!response.body) return Buffer.alloc(0)
  if (Number(response.headers.get('content-length')) > maxBytes) {
    await response.body.cancel()
    throw new UpstreamPolicyError('Upstream response is too large')
  }
  const reader = response.body.getReader()
  let buffer = Buffer.allocUnsafe(0)
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) return buffer.subarray(0, size)
      const nextSize = size + value.byteLength
      if (nextSize > maxBytes) {
        await reader.cancel()
        throw new UpstreamPolicyError('Upstream response is too large')
      }
      if (nextSize > buffer.length) {
        const larger = Buffer.allocUnsafe(Math.min(maxBytes, Math.max(nextSize, 1024, buffer.length * 2)))
        buffer.copy(larger, 0, 0, size)
        buffer = larger
      }
      buffer.set(value, size)
      size = nextSize
    }
  } finally {
    reader.releaseLock()
  }
}
