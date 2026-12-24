import { User } from "../../domain/users/user.js"

/** A user for a scenario's seed: everything a reader stores needs one. */
export function testUser(id: string): User {
    return new User({
        id,
        email: `${id}@example.com`,
        createdAt: new Date("2026-11-01T00:00:00.000Z"),
    })
}
