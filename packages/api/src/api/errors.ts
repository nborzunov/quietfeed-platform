import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify"
import { InvalidRssLink } from "../application/sources/refreshSource.js"
import { ErasureNotConfirmed } from "../domain/accounts/account.js"
import { MissingDigest } from "../domain/digests/digest.js"
import { MissingNotification } from "../domain/notifications/notification.js"
import { InvalidNotificationSettings } from "../domain/notifications/notificationSettings.js"
import { InvalidUnsubscribeToken } from "../domain/notifications/unsubscribeToken.js"
import { InvalidPageCursor } from "../domain/pagination.js"
import {
    CannotMarkListRead,
    InvalidPostList,
} from "../domain/posts/postList.js"
import { SourceUnavailable } from "../domain/sources/refreshPolicy.js"
import {
    InvalidRawRssLink,
    InvalidProfileLink,
    InvalidSpotifyShow,
    InvalidYouTubeChannel,
    SourceNotLoaded,
    PrivateProfile,
    UnreadableProfile,
    UnreadableSpotifyShow,
    UnreadableYouTubeChannel,
} from "../domain/sources/source.js"
import {
    AlreadySubscribed,
    InvalidSubscription,
    NotSubscribed,
} from "../domain/subscriptions/subscription.js"
import {
    InvalidUserPost,
    MissingUserPost,
} from "../domain/userPosts/userPost.js"
import {
    InvalidTopic,
    StaleTopicStructure,
    SubscriptionNotPlaced,
    TopicNotFound,
} from "../domain/topics/topicTree.js"
import { InvalidEmail, MissingUser } from "../domain/users/user.js"
import { isDatabaseUnavailable } from "../infrastructure/db/postgresError.js"
import { RATE_LIMIT_UNAVAILABLE } from "../infrastructure/redis/rateLimitStore.js"
import { isRedisUnavailable } from "../infrastructure/redis/redisConnection.js"
import type { CodedFailure } from "./errorCodes.js"

/*
 * One place decides how a failure leaves the API: an HTTP status plus the
 * `failure` body (`error` is a stable code clients branch on, `message` a short
 * English fallback). Routes throw domain errors and let the handler map them;
 * nothing internal (stack, SQL, provider responses) reaches the body.
 */

/** Response body for a request without a valid session. */
export const SIGNED_OUT = {
    error: "signed-out",
    message: "Your session has ended. Sign in again.",
} as const satisfies CodedFailure

export const FORBIDDEN = {
    error: "forbidden",
    message: "This belongs to another account.",
} as const satisfies CodedFailure

export const NOT_FOUND = {
    error: "not-found",
    message: "Nothing is here.",
} as const satisfies CodedFailure

export const INVALID_REQUEST = {
    error: "invalid-request",
    message: "This request isn't valid.",
} as const satisfies CodedFailure

export const RATE_LIMITED = {
    error: "rate-limited",
    message: "Too many requests. Wait a moment and try again.",
} as const satisfies CodedFailure

export const UNAVAILABLE = {
    error: "unavailable",
    message: "This is unavailable for a moment. Try again shortly.",
} as const satisfies CodedFailure

export const INTERNAL = {
    error: "internal",
    message: "Something went wrong on our side. Try again shortly.",
} as const satisfies CodedFailure

export const INVALID_EMAIL = {
    error: "invalid-email",
    message: "Enter a valid email.",
} as const satisfies CodedFailure

// Sign-in outcomes that are not domain errors (`requestSignInCode`, `verifySignInCode`).
export const INVALID_CODE = {
    error: "invalid-code",
    message: "That code didn't work.",
} as const satisfies CodedFailure

export const CODE_TOO_SOON = {
    error: "too-soon",
    message: "A code was just sent. Wait a minute before asking for another.",
} as const satisfies CodedFailure

export const MAIL_FAILED = {
    error: "mail-failed",
    message: "The sign-in email couldn't be sent.",
} as const satisfies CodedFailure

/** Seconds a client should wait after a 503 before trying again. */
export const UNAVAILABLE_RETRY_AFTER_SECONDS = 30

type ErrorClass = abstract new (...args: never[]) => Error

export type DomainFailure = { status: number; body: CodedFailure }

/**
 * Every domain error a reader can trigger, with its status and code. Errors not
 * listed are invariant violations (bad stored data, programming errors) and
 * answer 500.
 */
export const domainFailures: ReadonlyArray<
    readonly [ErrorClass, number, CodedFailure]
> = [
    // Adding a Source
    [
        InvalidRawRssLink,
        400,
        {
            error: "invalid-link",
            message: "Enter a public link that starts with http or https.",
        },
    ],
    [
        InvalidYouTubeChannel,
        400,
        {
            error: "invalid-youtube-link",
            message: "Paste a link to a YouTube channel.",
        },
    ],
    [
        InvalidSpotifyShow,
        400,
        {
            error: "invalid-spotify-link",
            message: "Paste a link to a Spotify show.",
        },
    ],
    [
        InvalidRssLink,
        422,
        { error: "not-a-feed", message: "This link isn't a feed we can read." },
    ],
    [
        UnreadableYouTubeChannel,
        422,
        {
            error: "youtube-unreadable",
            message: "This YouTube channel couldn't be read.",
        },
    ],
    [
        UnreadableSpotifyShow,
        422,
        {
            error: "spotify-unreadable",
            message: "This Spotify show couldn't be read.",
        },
    ],
    [
        InvalidProfileLink,
        400,
        {
            error: "invalid-profile-link",
            message: "Paste a link to a profile or channel page.",
        },
    ],
    [
        UnreadableProfile,
        422,
        {
            error: "profile-unreadable",
            message: "This account couldn't be read.",
        },
    ],
    [
        PrivateProfile,
        422,
        {
            error: "profile-private",
            message: "This account only shows its posts to signed-in people.",
        },
    ],
    [
        SourceNotLoaded,
        409,
        {
            error: "preview-required",
            message: "Check the link before subscribing.",
        },
    ],
    [
        AlreadySubscribed,
        409,
        {
            error: "already-subscribed",
            message: "You already follow this Source.",
        },
    ],
    // Reading
    [
        NotSubscribed,
        400,
        {
            error: "not-subscribed",
            message: "You don't follow this Source.",
        },
    ],
    [
        MissingUserPost,
        404,
        { error: "post-not-found", message: "This Post isn't available." },
    ],
    [
        MissingNotification,
        404,
        {
            error: "notification-not-found",
            message: "This notification isn't available.",
        },
    ],
    [
        MissingDigest,
        404,
        { error: "digest-not-found", message: "This Digest isn't available." },
    ],
    [
        InvalidPageCursor,
        400,
        {
            error: "invalid-cursor",
            message: "This list has changed. Load it again.",
        },
    ],
    [InvalidPostList, 400, INVALID_REQUEST],
    [InvalidUserPost, 400, INVALID_REQUEST],
    [CannotMarkListRead, 400, INVALID_REQUEST],
    // Topics
    [
        StaleTopicStructure,
        409,
        {
            error: "stale-topic-structure",
            message: "Topics changed. Reload before organizing them again.",
        },
    ],
    [
        TopicNotFound,
        404,
        { error: "topic-not-found", message: "This Topic doesn't exist." },
    ],
    [
        InvalidTopic,
        400,
        {
            error: "invalid-topic",
            message: "This change to your Topics isn't possible.",
        },
    ],
    [
        SubscriptionNotPlaced,
        400,
        {
            error: "not-subscribed",
            message: "You don't follow this Source.",
        },
    ],
    // Settings and account
    [
        InvalidNotificationSettings,
        400,
        { error: "invalid-settings", message: "These settings aren't valid." },
    ],
    [
        ErasureNotConfirmed,
        400,
        {
            error: "not-confirmed",
            message: "Type your account email to confirm.",
        },
    ],
    [
        InvalidUnsubscribeToken,
        400,
        {
            error: "invalid-token",
            message: "This unsubscribe link isn't valid.",
        },
    ],
    [InvalidEmail, 400, INVALID_EMAIL],
    [InvalidSubscription, 400, INVALID_REQUEST],
    // A session whose account no longer exists.
    [MissingUser, 401, SIGNED_OUT],
]

/** The status and body for a domain error, or undefined when it is not one a reader can cause. */
export function domainFailure(error: unknown): DomainFailure | undefined {
    if (error instanceof SourceUnavailable)
        return {
            status: 422,
            body: error.removed
                ? {
                      error: "source-removed",
                      message: "This Source is no longer at this link.",
                  }
                : {
                      error: "source-unavailable",
                      message: "This Source isn't responding right now.",
                  },
        }
    for (const [type, status, body] of domainFailures)
        if (error instanceof type) return { status, body }
    return undefined
}

function statusOf(error: unknown): number | undefined {
    if (typeof error !== "object" || error === null) return undefined
    const status = (error as { statusCode?: unknown }).statusCode
    return typeof status === "number" ? status : undefined
}

function hasCode(error: unknown, code: string): boolean {
    return (
        typeof error === "object" &&
        error !== null &&
        (error as { code?: unknown }).code === code
    )
}

function isValidationError(error: unknown): boolean {
    return (
        typeof error === "object" &&
        error !== null &&
        "validation" in error &&
        Boolean(error.validation)
    )
}

/** A dependency is down for a moment: 503 with how long to wait. */
function sendUnavailable(
    request: FastifyRequest,
    reply: FastifyReply,
    error: unknown,
) {
    logFailure(request, error, 503)
    return reply
        .code(503)
        .header("retry-after", String(UNAVAILABLE_RETRY_AFTER_SECONDS))
        .send(UNAVAILABLE)
}

function logFailure(request: FastifyRequest, error: unknown, status: number) {
    request.log.error(
        { err: error, reqId: request.id, statusCode: status },
        "request failed",
    )
}

/**
 * Installs the API-wide error and not-found handlers. Register it on the root
 * instance before the routes; route plugins inherit it.
 */
export function registerErrorHandling(app: FastifyInstance) {
    app.setNotFoundHandler((_request, reply) =>
        reply.code(404).header("cache-control", "no-store").send(NOT_FOUND),
    )

    // `unknown`: anything can be thrown, not only Errors.
    app.setErrorHandler((error: unknown, request, reply) => {
        const mapped = domainFailure(error)
        if (mapped) return reply.code(mapped.status).send(mapped.body)

        // A shared rate limit that cannot be checked refuses the request.
        if (hasCode(error, RATE_LIMIT_UNAVAILABLE))
            return sendUnavailable(request, reply, error)

        if (isValidationError(error))
            return reply.code(400).send(INVALID_REQUEST)

        const status = statusOf(error)
        // @fastify/rate-limit throws its response with the status; retry-after is already set.
        if (status === 429) return reply.code(429).send(RATE_LIMITED)
        if (status === 403) return reply.code(403).send(FORBIDDEN)
        if (status !== undefined && status >= 400 && status < 500)
            return reply.code(status).send(INVALID_REQUEST)

        reply.header("x-request-id", request.id)
        if (isDatabaseUnavailable(error) || isRedisUnavailable(error))
            return sendUnavailable(request, reply, error)
        logFailure(request, error, 500)
        return reply.code(500).send(INTERNAL)
    })
}
