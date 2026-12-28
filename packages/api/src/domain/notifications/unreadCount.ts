/** How many of one user's Notifications are unread, at one point in their order. */
export interface UnreadNotificationCount {
    unreadCount: number
    /**
     * Unread sequence: a per-user number that grows with every change to that
     * user's Notifications. Of two counts, the one with the higher number is
     * newer; equal numbers mean the same count. 0 before the first change.
     */
    unreadSequence: number
}
