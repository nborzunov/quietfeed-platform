---
inclusion: always
---

# Control flow

Write a branch as an `if`. Return, continue, or throw as soon as the outcome is known.

Use `??` and `?.` for a missing value. Use an `if` when a condition chooses between calls.

```typescript
if (!source || source.isStale(now)) {
    posts = await refreshSource(rssLink, deps)
} else {
    posts = await deps.posts.listByLink(rssLink)
}
```

When one side is finished, return instead of nesting the rest. When both sides continue into the same work, keep one `if` / `else`.
