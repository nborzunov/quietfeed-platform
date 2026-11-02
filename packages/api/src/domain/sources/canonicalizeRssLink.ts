import { lookup } from "node:dns/promises"
import { BlockList, isIP } from "node:net"
import { InvalidRawRssLink } from "./source.js"

const blocked = new BlockList()
for (const [address, prefix] of [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
] as const) {
    blocked.addSubnet(address, prefix, "ipv4")
}
blocked.addAddress("::", "ipv6")
blocked.addAddress("::1", "ipv6")
blocked.addSubnet("fc00::", 7, "ipv6")
blocked.addSubnet("fe80::", 10, "ipv6")
blocked.addSubnet("ff00::", 8, "ipv6")

function isLocalName(hostname: string): boolean {
    const name = hostname.toLowerCase().replace(/\.$/, "")
    return name === "localhost" || name.endsWith(".localhost") || name.endsWith(".local")
}

function isPublicAddress(address: string): boolean {
    const mapped = address.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i)
    if (mapped) return !blocked.check(mapped[1], "ipv4")
    const family = isIP(address)
    if (family === 4) return !blocked.check(address, "ipv4")
    if (family === 6) return !blocked.check(address, "ipv6")
    return false
}

export async function canonicalizeRssLink(rawRssLink: string): Promise<string> {
    let url: URL
    try {
        url = new URL(rawRssLink.trim())
    } catch {
        throw new InvalidRawRssLink()
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new InvalidRawRssLink()
    if (url.username !== "" || url.password !== "") throw new InvalidRawRssLink()

    const host = url.hostname.replace(/^\[|\]$/g, "")
    if (host.length === 0 || isLocalName(host)) throw new InvalidRawRssLink()
    if (isIP(host) !== 0) {
        if (!isPublicAddress(host)) throw new InvalidRawRssLink()
    } else {
        let records
        try {
            records = await lookup(host, { all: true, verbatim: true })
        } catch {
            throw new InvalidRawRssLink()
        }
        if (records.length === 0 || records.some((record) => !isPublicAddress(record.address))) {
            throw new InvalidRawRssLink()
        }
    }

    url.hash = ""
    const pathname = url.pathname.replace(/\/+$/, "")
    if (pathname.length === 0) {
        url.pathname = "/"
        return url.search.length === 0 ? url.origin : url.toString()
    }
    url.pathname = pathname
    return url.toString()
}
