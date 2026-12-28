import type { User } from "./user.js"

export interface UserRepository {
    findById(id: string): Promise<User | null>
    findByEmail(email: string): Promise<User | null>
    /** The account used the app at `at`; kept to the hour, so most calls write nothing. */
    recordActivity(id: string, at: Date): Promise<void>
    save(user: User): Promise<void>
}
