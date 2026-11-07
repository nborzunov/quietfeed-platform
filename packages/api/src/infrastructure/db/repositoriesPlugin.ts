import fp from "fastify-plugin"
import type { Transaction } from "../../application/transaction.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import { PostgresPostRepository } from "../posts/postgresPostRepository.js"
import { PostgresSourceRepository } from "../sources/postgresSourceRepository.js"
import { PostgresSubscriptionRepository } from "../subscriptions/postgresSubscriptionRepository.js"
import { PostgresUserPostRepository } from "../userPosts/postgresUserPostRepository.js"
import { DatabaseHandle } from "./databaseHandle.js"

declare module "fastify" {
    interface FastifyInstance {
        repositories: {
            sources: SourceRepository
            posts: PostRepository
            subscriptions: SubscriptionRepository
            userPosts: UserPostRepository
        }
        transaction: Transaction
    }
}

export const repositoriesPlugin = fp(async function repositoriesPlugin(fastify) {
    const database = new DatabaseHandle(fastify.db)
    fastify.decorate("repositories", {
        sources: new PostgresSourceRepository(database),
        posts: new PostgresPostRepository(database),
        subscriptions: new PostgresSubscriptionRepository(database),
        userPosts: new PostgresUserPostRepository(database),
    })
    fastify.decorate("transaction", (work) => database.transaction(work))
}, {
    name: "repositories",
    dependencies: ["database"],
})
