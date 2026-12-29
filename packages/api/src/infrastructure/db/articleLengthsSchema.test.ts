import assert from "node:assert/strict"
import { test } from "node:test"
import { Post } from "../../domain/posts/post.js"
import { withReadingLengths } from "../../domain/posts/postLength.js"
import { platformGroupOf } from "../../domain/sources/platformHealth.js"
import { withDatabaseBefore } from "../../test/support/scratchDatabase.js"

const skip = !process.env.TEST_DATABASE_URL && "TEST_DATABASE_URL is not set"

const long = (words: number) =>
    `<h2>It&#8217;s a <em>story</em></h2><style>p { color: red }</style><p>${"word ".repeat(words)}</p><!-- not > read -->&nbsp;<script>if (a < b) run("x y z")</script>`

test(
    "migrations 0027 to 0029 run on stored data: articles get the length the app works out, no other Post does (#157)",
    { skip },
    async () => {
        await withDatabaseBefore(
            "0027_podcasts_and_length",
            async (pool, migrateRest) => {
                const texts: Record<string, string[]> = {
                    // Whole articles, one of them short.
                    "https://blog.example/feed": [
                        long(1200),
                        long(500),
                        "<p>Brief.</p>",
                        "",
                    ],
                    "https://japan.example/feed": [
                        "橋の歌を聞く。".repeat(300),
                    ],
                    // Only summaries, but for one.
                    "https://news.example/feed": [
                        ...Array<string>(9).fill("<p>The start of it…</p>"),
                        long(900),
                    ],
                    "https://bsky.app/profile/did:plc:x": ["A short thought."],
                    "https://show.example/feed": [long(300)],
                    "https://videos.example/feed": [long(400)],
                }
                // Its Posts link to YouTube videos.
                const linkOf = (rssLink: string) =>
                    rssLink.includes("videos")
                        ? "https://www.youtube.com/watch?v=aaaaaaaaaaa"
                        : rssLink
                const posts: Post[] = []
                for (const [rssLink, contents] of Object.entries(texts)) {
                    const kind = rssLink.includes("show") ? "podcast" : "posts"
                    await pool.query(
                        "insert into sources (rss_link, kind, platform, last_fetch_at) values ($1, $2, $3, now())",
                        [rssLink, kind, platformGroupOf(rssLink)],
                    )
                    const stored = contents.map(
                        (content, index) =>
                            new Post({
                                id: `${rssLink}#${index}`,
                                rssLink,
                                title: "T",
                                link: linkOf(rssLink),
                                content,
                                contentSnippet: "",
                                summary: "",
                                publishedAt: new Date(index * 1000),
                            }),
                    )
                    for (const post of stored)
                        await pool.query(
                            `insert into posts (id, rss_link, title, link, pub_date, content, content_snippet, summary)
                             values ($1, $2, 'T', $5, $3, $4, '', '')`,
                            [
                                post.id,
                                rssLink,
                                post.publishedAt,
                                post.content,
                                post.link,
                            ],
                        )
                    posts.push(...withReadingLengths(stored, kind))
                }
                await pool.query("delete from search_index_changes")
                await migrateRest()

                const { rows } = await pool.query<{
                    id: string
                    length: number | null
                }>("select id, length_seconds as length from posts")
                assert.deepEqual(
                    new Map(rows.map(({ id, length }) => [id, length])),
                    new Map(
                        posts.map(({ id, lengthSeconds }) => [
                            id,
                            lengthSeconds ?? null,
                        ]),
                    ),
                )
                assert.equal(rows.filter(({ length }) => length).length, 6)
                // The search copy holds no length: nothing to copy again.
                const changes = await pool.query(
                    "select 1 from search_index_changes",
                )
                assert.equal(changes.rowCount, 0)
            },
        )
    },
)
