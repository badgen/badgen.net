import { readJson, request } from './http'

const rand = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)]
type SearchParams = Record<string, string | number | undefined>

export function restCodeberg(path: string, searchParams: SearchParams, fullResponse: true): Promise<Response>
export function restCodeberg<T = any>(path: string, searchParams?: SearchParams, fullResponse?: false): Promise<T>
export async function restCodeberg(path: string, searchParams?: SearchParams, fullResponse = false) {
  const token = pickCodebergToken()
  const headers = {
    accept: 'application/json',
    authorization: token ? `token ${token}` : undefined,
  }
  const baseUrl = 'https://codeberg.org/api/v1'
  const response = await request(path, { baseUrl, headers, searchParams })
  if (fullResponse) {
    await response.body?.cancel()
    return response
  }
  return readJson(response)
}

function pickCodebergToken() {
  const { CODEBERG_TOKENS } = process.env
  if (!CODEBERG_TOKENS) {
    return null
  }
  const tokens = CODEBERG_TOKENS.split(',').map(segment => segment.trim())
  return rand(tokens)
}
