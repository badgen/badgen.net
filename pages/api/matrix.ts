import type { RequestOptions } from '../../libs/http'
import { requestJson } from '../../libs/http'
import { millify } from '../../libs/utils'
import { BadgenError, createBadgenHandler, PathArgs } from '../../libs/create-badgen-handler-next'

const BRAND_COLOR = 'black'
const MAX_PAGES = 5
const TOTAL_TIMEOUT_MS = 6400

type PublicRoom = {
  room_id: string
  num_joined_members: number
}

export default createBadgenHandler({
  title: 'Matrix',
  examples: {
    '/matrix/members/rust/matrix.org': 'members',
    '/matrix/members/thisweekinmatrix': 'members',
    '/matrix/members/archlinux/archlinux.org': 'members',
  },
  handlers: {
    '/matrix/members/:room/:server?': handler
  }
})

async function handler ({ room, server = 'matrix.org' }: PathArgs) {
  const roomName = room.replace(/^#/, '')
  const membersCount = await fetchMembersCount(roomName, server)
  if (membersCount === undefined || !Number.isFinite(membersCount)) {
    return {
      subject: 'matrix',
      status: 'unknown',
      color: 'grey'
    }
  }

  const status = [
    millify(membersCount),
    server === 'gitter.im' ? 'gitter' : '',
    membersCount === 1 ? 'member' : 'members'
  ].join(' ')

  return {
    subject: `#${roomName}:${server}`,
    status,
    color: BRAND_COLOR
  }
}

async function fetchMembersCount(roomName: string, server: string) {
  const signal = AbortSignal.timeout(TOTAL_TIMEOUT_MS)
  const homeserver = await getHomeserver(server, signal)
  const requestOptions = { baseUrl: `${homeserver.replace(/\/$/, '')}/_matrix/client/r0`, signal }
  const roomAlias = `#${roomName}:${server}`
  const room = await findPublicRoom(requestOptions, roomAlias)
  return room?.num_joined_members
}

// https://matrix.org/docs/spec/client_server/latest#get-well-known-matrix-client
async function getHomeserver(server: string, signal: AbortSignal) {
  const endpoint = `https://${server}/.well-known/matrix/client`
  const { 'm.homeserver': homeserver } = await requestJson<any>(endpoint, { signal })
  if (typeof homeserver?.base_url === 'string' && URL.canParse(homeserver.base_url)) {
    const url = new URL(homeserver.base_url)
    if (url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash) return url.href
  }
  throw new BadgenError({ status: 'invalid homeserver', code: 502 })
}

// https://matrix.org/docs/spec/client_server/latest#get-matrix-client-r0-publicrooms
async function findPublicRoom(requestOptions: RequestOptions, roomAlias: string) {
  const roomId = await getRoomId(requestOptions, roomAlias)
  const searchParams = new URLSearchParams({ limit: '500' })
  const seenCursors = new Set<string>()

  for (let page = 0; page < MAX_PAGES; page++) {
    const { chunk, next_batch } = await requestJson<{ chunk: PublicRoom[], next_batch?: string }>(
      'publicRooms', { ...requestOptions, searchParams })
    const room = chunk.find(it => it.room_id === roomId)
    if (room) return room
    if (typeof next_batch !== 'string' || !next_batch || seenCursors.has(next_batch)) return
    seenCursors.add(next_batch)
    searchParams.set('since', next_batch)
  }
}

// https://matrix.org/docs/spec/client_server/latest#get-matrix-client-r0-directory-room-roomalias
async function getRoomId(requestOptions: RequestOptions, roomAlias: string) {
  const endpoint = `directory/room/${encodeURIComponent(roomAlias)}`
  const { room_id } = await requestJson<any>(endpoint, requestOptions)
  return room_id
}
