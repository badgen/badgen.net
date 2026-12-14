import { promises as dns } from 'node:dns'
import { BlockList, isIP } from 'node:net'
import type { LookupFunction } from 'node:net'
import { Agent } from 'undici'

const nonPublicV4 = new BlockList()
const globalUnicastV6 = new BlockList()
const specialUseV6 = new BlockList()

// IANA special-purpose, multicast and reserved space, plus Azure WireServer.
for (const [network, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['168.63.129.16', 32], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) {
  nonPublicV4.addSubnet(network, bits)
}
globalUnicastV6.addSubnet('2000::', 3, 'ipv6')
for (const [network, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) {
  specialUseV6.addSubnet(network, bits, 'ipv6')
}

function isPublicAddress (address: string): boolean {
  const family = isIP(address)
  if (family === 4) return !nonPublicV4.check(address)
  return family === 6 && globalUnicastV6.check(address, 'ipv6') && !specialUseV6.check(address, 'ipv6')
}

export class UpstreamPolicyError extends Error {}

export function validateUpstreamUrl (url: URL, trustedOrigin?: string): boolean {
  const isTrusted = url.origin === trustedOrigin
  if (url.username || url.password || (url.protocol !== 'https:' && !(isTrusted && url.protocol === 'http:'))) {
    throw new UpstreamPolicyError('Upstream URL must use HTTPS without embedded credentials')
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '')
  // Node bypasses the DNS callback for IP literals.
  if (!isTrusted && isIP(hostname) && !isPublicAddress(hostname)) {
    throw new UpstreamPolicyError('Upstream IP address must be public')
  }
  return isTrusted
}

const lookupPublicAddresses: LookupFunction = (hostname, options, callback) => {
  // Resolve once per connection, then give the checked addresses directly to
  // the socket. Keep the original hostname for TLS verification and HTTP Host.
  dns.lookup(hostname, { all: true }).then(addresses => {
    if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
      throw new UpstreamPolicyError('Upstream DNS addresses must be public')
    }
    const eligible = options.family ? addresses.filter(({ family }) => family === options.family) : addresses
    if (!eligible.length) throw new UpstreamPolicyError('Upstream DNS returned no usable addresses')
    return eligible
  }).then(addresses => {
    if (options.all) callback(null, addresses)
    else callback(null, addresses[0].address, addresses[0].family)
  }, error => callback(error, []))
}

export const publicDispatcher = new Agent({ connect: { lookup: lookupPublicAddresses } })
