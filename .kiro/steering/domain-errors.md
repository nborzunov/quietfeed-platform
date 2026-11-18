---
inclusion: always
---

# Domain errors

Define an error for an entity in that entity's file, next to the other errors for it. `InvalidSource` and `MissingSource` live in `domain/sources/source.ts`. `InvalidSubscription` and `NotSubscribed` live in `domain/subscriptions/subscription.ts`. `InvalidPost` lives in `domain/posts/post.ts`.

Do not add a separate file for one error class.
