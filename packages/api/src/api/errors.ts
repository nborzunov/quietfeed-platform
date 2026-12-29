import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify"
import { InvalidRssLink } from "../application/sources/refreshSource.js"
import { ErasureNotConfirmed } from "../domain/accounts/account.js"
import { MissingDigest } from "../domain/digests/digest.js"
import { MissingNotification } from "../domain/notifications/notification.js"
import { InvalidNotificationSettings } from "../domain/notifications/notificationSettings.js"
import { ImportRunning, MissingImportRun } from "../domain/imports/importRun.js"
import {
    InvalidMuteRule,
    MissingMuteRule,
    TooManyMuteRules,
} from "../domain/muting/muteRule.js"
import { ShortsNotSupported } from "../domain/sources/youtubeVideo.js"
import {
    InvalidImportFile,
    NoImportedFeeds,
    ImportFileTooLarge,
    TooManyImportedFeeds,
} from "../domain/imports/importedSubscriptions.js"
import { PersonalFeed } from "../domain/sources/personalFeed.js"
import { InvalidUnsubscribeToken } from "../domain/notifications/unsubscribeToken.js"
import { InvalidPageCursor } from "../domain/pagination.js"
import {
    CannotMarkListRead,
    InvalidPostList,
} from "../domain/posts/postList.js"
import { InvalidPushDevice } from "../domain/push/pushDevice.js"
import { PlatformOff } from "../domain/sources/platformsOff.js"
import {
    RefreshesBusy,
    SourceUnavailable,
} from "../domain/sources/refreshPolicy.js"
import {
    InvalidRawRssLink,
    InvalidProfileLink,
    InvalidSpotifyShow,
    InvalidYouTubeChannel,
    InvalidYouTubePlaylist,
    NoFeedFound,
    PodcastWithoutFeed,
    UnknownPodcast,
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
 * `failure` body: `error`, a stable code. Clients own the words (the web client maps
 * each code in `lib/api-failure.ts`), so the API never sends text. Routes throw domain errors and let the handler map them;
 * nothing internal (stack, SQL, provider responses) reaches the body.
 */

/** Response body for a request without a valid session. */
export const SIGNED_OUT = {
    error: "signed-out",
} as const satisfies CodedFailure

export const FORBIDDEN = {
    error: "forbidden",
} as const satisfies CodedFailure

export const NOT_FOUND = {
    error: "not-found",
} as const satisfies CodedFailure

export const INVALID_REQUEST = {
    error: "invalid-request",
} as const satisfies CodedFailure

export const RATE_LIMITED = {
    error: "rate-limited",
} as const satisfies CodedFailure

export const UNAVAILABLE = {
    error: "unavailable",
} as const satisfies CodedFailure

export const SEARCH_UNAVAILABLE = {
    error: "search-unavailable",
} as const satisfies CodedFailure

export const INTERNAL = {
    error: "internal",
} as const satisfies CodedFailure

export const INVALID_EMAIL = {
    error: "invalid-email",
} as const satisfies CodedFailure

// Sign-in outcomes that are not domain errors (`requestSignInCode`, `verifySignInCode`).
export const INVALID_CODE = {
    error: "invalid-code",
} as const satisfies CodedFailure

export const CODE_TOO_SOON = {
    error: "too-soon",
} as const satisfies CodedFailure

export const MAIL_FAILED = {
    error: "mail-failed",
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
        },
    ],
    [
        InvalidYouTubeChannel,
        400,
        {
            error: "invalid-youtube-link",
        },
    ],
    [InvalidYouTubePlaylist, 400, { error: "invalid-youtube-playlist" }],
    [
        InvalidSpotifyShow,
        400,
        {
            error: "invalid-spotify-link",
        },
    ],
    [InvalidRssLink, 422, { error: "not-a-feed" }],
    [NoFeedFound, 422, { error: "no-feed-found" }],
    [PersonalFeed, 422, { error: "personal-feed" }],
    [UnknownPodcast, 422, { error: "podcast-not-found" }],
    [PodcastWithoutFeed, 422, { error: "podcast-without-feed" }],
    [
        UnreadableYouTubeChannel,
        422,
        {
            error: "youtube-unreadable",
        },
    ],
    [
        UnreadableSpotifyShow,
        422,
        {
            error: "spotify-unreadable",
        },
    ],
    [
        InvalidProfileLink,
        400,
        {
            error: "invalid-profile-link",
        },
    ],
    [
        UnreadableProfile,
        422,
        {
            error: "profile-unreadable",
        },
    ],
    [
        PrivateProfile,
        422,
        {
            error: "profile-private",
        },
    ],
    [PlatformOff, 422, { error: "platform-off" }],
    [
        SourceNotLoaded,
        409,
        {
            error: "preview-required",
        },
    ],
    [
        AlreadySubscribed,
        409,
        {
            error: "already-subscribed",
        },
    ],
    // Reading
    [
        NotSubscribed,
        400,
        {
            error: "not-subscribed",
        },
    ],
    [MissingUserPost, 404, { error: "post-not-found" }],
    [
        MissingNotification,
        404,
        {
            error: "notification-not-found",
        },
    ],
    [MissingDigest, 404, { error: "digest-not-found" }],
    [
        InvalidPageCursor,
        400,
        {
            error: "invalid-cursor",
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
        },
    ],
    [TopicNotFound, 404, { error: "topic-not-found" }],
    [
        InvalidTopic,
        400,
        {
            error: "invalid-topic",
        },
    ],
    [
        SubscriptionNotPlaced,
        400,
        {
            error: "not-subscribed",
        },
    ],
    // Importing Subscriptions
    [InvalidImportFile, 400, { error: "invalid-import-file" }],
    [ImportFileTooLarge, 413, { error: "import-too-large" }],
    [TooManyImportedFeeds, 400, { error: "import-too-many-feeds" }],
    [NoImportedFeeds, 400, { error: "import-empty" }],
    [ImportRunning, 409, { error: "import-running" }],
    [MissingImportRun, 404, NOT_FOUND],
    // Muting
    [MissingMuteRule, 404, { error: "mute-rule-not-found" }],
    [InvalidMuteRule, 400, { error: "invalid-mute-rule" }],
    [TooManyMuteRules, 409, { error: "too-many-mute-rules" }],
    [ShortsNotSupported, 400, { error: "shorts-not-supported" }],
    // Settings and account
    [InvalidNotificationSettings, 400, { error: "invalid-settings" }],
    [InvalidPushDevice, 400, { error: "invalid-push-device" }],
    [
        ErasureNotConfirmed,
        400,
        {
            error: "not-confirmed",
        },
    ],
    [
        InvalidUnsubscribeToken,
        400,
        {
            error: "invalid-token",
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
                  }
                : {
                      error: "source-unavailable",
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

        // Nothing is wrong with the Source; the refresh can succeed later unchanged.
        if (error instanceof RefreshesBusy)
            return sendUnavailable(request, reply, error)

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
