import { lookup as dnsLookup } from "node:dns/promises"
import type { LookupAddress, LookupOptions } from "node:dns"

export type ResolveHost = (hostname: string) => Promise<LookupAddress[]>

export const systemResolve: ResolveHost = (hostname) =>
    dnsLookup(hostname, { all: true, verbatim: true })

/** The address policy refuses the connection; trying again does not help. */
export class BlockedAddress extends Error {}

/**
 * A `lookup` for `net.connect` that only ever hands out checked addresses.
 * The socket connects to exactly the addresses validated here, so DNS
 * rebinding between a check and the connect is impossible. Any non-public
 * answer rejects the whole host.
 */
export function guardedLookup(
    resolve: ResolveHost,
    isAllowedAddress: (address: string) => boolean,
) {
    return (
        hostname: string,
        options: LookupOptions,
        callback: (
            error: NodeJS.ErrnoException | null,
            address: string | LookupAddress[],
            family?: number,
        ) => void,
    ): void => {
        resolve(hostname)
            .then((answers) => {
                if (answers.length === 0)
                    throw new BlockedAddress(`${hostname} has no addresses`)
                const blocked = answers.find(
                    (answer) => !isAllowedAddress(answer.address),
                )
                if (blocked)
                    throw new BlockedAddress(
                        `${hostname} resolves to a non-public address`,
                    )
                const family =
                    options.family === "IPv4"
                        ? 4
                        : options.family === "IPv6"
                          ? 6
                          : options.family
                const usable = family
                    ? answers.filter((answer) => answer.family === family)
                    : answers
                const first = usable[0]
                if (!first)
                    throw new BlockedAddress(
                        `${hostname} has no usable address`,
                    )
                if (options.all) callback(null, usable)
                else callback(null, first.address, first.family)
            })
            .catch((error: NodeJS.ErrnoException) => callback(error, ""))
    }
}

/** The refusal behind a failed request, which hides it as its cause. */
export function blockedAddressIn(error: unknown): BlockedAddress | undefined {
    let current: unknown = error
    for (let depth = 0; depth < 5 && current; depth += 1) {
        if (current instanceof BlockedAddress) return current
        if (current instanceof AggregateError) {
            const inner = current.errors.find(
                (item) => item instanceof BlockedAddress,
            )
            if (inner) return inner as BlockedAddress
        }
        current = (current as { cause?: unknown }).cause
    }
    return undefined
}
