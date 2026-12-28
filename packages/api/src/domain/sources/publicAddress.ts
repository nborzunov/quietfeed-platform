import ipaddr from "ipaddr.js"

/**
 * Whether an IP address is a public unicast address, which the app may read
 * Sources and images from. Everything else is refused: private, loopback, link-local,
 * unspecified (0.0.0.0, ::), carrier-grade NAT, multicast, broadcast, reserved
 * and documentation ranges, unique-local IPv6, and IPv6 forms that embed an
 * IPv4 address (mapped, compatible, NAT64, 6to4, Teredo). IPv4-mapped IPv6 is
 * judged by its IPv4 address.
 */
export function isPublicAddress(address: string): boolean {
    if (!ipaddr.isValid(address)) return false
    let parsed: ipaddr.IPv4 | ipaddr.IPv6
    try {
        parsed = ipaddr.process(address)
    } catch {
        return false
    }
    if (parsed.kind() === "ipv6") {
        const parts = (parsed as ipaddr.IPv6).parts
        // ::/96 (IPv4-compatible, deprecated) is reported as unicast by ipaddr.js.
        if (parts.slice(0, 6).every((part) => part === 0)) return false
    }
    return parsed.range() === "unicast"
}
