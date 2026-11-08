export class InvalidUser extends Error {
    constructor(message: string) {
        super(message)
    }
}

export class MissingUser extends Error {
    readonly userId: string

    constructor(userId: string) {
        super("This user does not exist")
        this.userId = userId
    }
}

export class InvalidEmail extends Error {
    constructor() {
        super("Enter a valid email")
    }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function normalizeEmail(value: string): string {
    const email = value.trim().toLowerCase()
    if (email.length === 0 || email.length > 320 || !EMAIL.test(email)) {
        throw new InvalidEmail()
    }
    return email
}

export class User {
    readonly id: string
    readonly email: string
    readonly createdAt: Date

    constructor(input: { id: string; email: string; createdAt: Date }) {
        const id = input.id.trim()
        if (id.length === 0) throw new InvalidUser("User id is required")
        if (Number.isNaN(input.createdAt.getTime())) throw new InvalidUser("createdAt is required")

        this.id = id
        this.email = normalizeEmail(input.email)
        this.createdAt = input.createdAt
    }
}
