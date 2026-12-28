import type { SessionRepository } from "../../domain/auth/sessionRepository.js"
import type { SignInCodeRepository } from "../../domain/auth/signInCodeRepository.js"
import type { PushDeviceRepository } from "../../domain/push/pushDeviceRepository.js"
import type { UserRepository } from "../../domain/users/userRepository.js"
import type { Transaction } from "../transaction.js"

export interface Mailer {
    sendSignInCode(email: string, code: string): Promise<void>
}

export interface AuthDeps {
    users: UserRepository
    signInCodes: SignInCodeRepository
    sessions: SessionRepository
    pushDevices: Pick<PushDeviceRepository, "deleteByEndpoint">
    mailer: Mailer
    sessionSecret: string
    now: () => Date
    transaction: Transaction
}
