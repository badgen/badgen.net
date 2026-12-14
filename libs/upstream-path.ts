import { BadgenError } from './create-badgen-handler-next'

export function encodePathSegment (value: string): string {
  // The URL parser normalizes dot segments even if their dots are percent-encoded.
  if (!value || value === '.' || value === '..' || /[/\\\p{Cc}]/u.test(value)) {
    throw new BadgenError({ status: 'invalid path parameter', code: 400 })
  }
  return encodeURIComponent(value)
}

export function repositoryPath (owner: string, repo: string): string {
  return `repos/${encodePathSegment(owner)}/${encodePathSegment(repo)}`
}

export function encodeGitRef (ref: string): string {
  return ref.split('/').map(encodePathSegment).join('%2F')
}
