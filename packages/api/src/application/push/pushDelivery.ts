import type { Notification } from "../../domain/notifications/notification.js"
import type { PushDevice } from "../../domain/push/pushDevice.js"

/** One notification for one browser. */
export type PushJob = {
    userId: string
    notificationId: string
    deviceId: string
}

/** Queues pushes; adding one twice keeps a single job. */
export interface PushQueue {
    enqueue(job: PushJob): Promise<void>
}

/** What the service worker (`packages/web/src/service-worker.ts`) shows and opens. */
export type PushMessage = {
    title: string
    body: string
    /** The app path a click opens. */
    url: string
}

export interface PushMessages {
    /** Null when there is nothing left to show, for example the Post is gone. */
    compose(notification: Notification): Promise<PushMessage | null>
}

/**
 * `gone`: the push service says the browser no longer listens (404 or 410).
 * `refused`: it won't take this message, and trying again won't change that.
 */
export type PushOutcome = "sent" | "gone" | "refused"

export interface PushSender {
    /** Throws when a later try may work. */
    send(
        device: PushDevice,
        payload: string,
        options: { keepForMs: number },
    ): Promise<PushOutcome>
}
