import {
    loadArticle,
    type ArticleQueue,
    type LoadArticleDeps,
} from "../../application/posts/fullArticle.js"
import type { JobRuntime } from "../queue/jobRuntime.js"
import { deterministicJobId } from "../queue/jobs.js"

/** Pages read at once by one instance. */
const PAGES_AT_ONCE = 4

export function bullmqArticleQueue(jobs: JobRuntime): ArticleQueue {
    return {
        async enqueueArticle({ postId, tries }) {
            await jobs.enqueue(
                "post.article",
                { postId },
                { jobId: deterministicJobId("post.article", postId, tries) },
            )
        },
    }
}

/** Loads full articles on a queue of their own: a slow site delays nothing else. */
export function registerArticleJobs(
    jobs: JobRuntime,
    deps: LoadArticleDeps,
): void {
    jobs.configureQueue("articles", { concurrency: PAGES_AT_ONCE })
    jobs.handle<{ postId: string }>(
        "post.article",
        async ({ data }, { signal }) => ({
            outcome: await loadArticle(data.postId, deps, signal),
        }),
    )
}
