import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception';
import Parser from 'rss-parser';

const app = new Hono()
let parser = new Parser();

app.get('/', (c) => {
  return c.text('Hello Hono!')
})

app.get('/health', (c) => {
  return c.json({ ok: true })
})

const FEED_FRESHNESS_INTERVAL = 15 * 60 * 1000 // 15 minutes

let feedsTable: Map<string, { rssLink: string, lastFetchAt?: Date, feedTitle?: string }> = new Map();
let userFeedsTable: Map<string, Set<string>> = new Map();

app.post('/echo', async (c) => {
  const body = await c.req.json<{ url: string }>()
  return c.json({ ok: true, received: body })
})

app.get('/feed', async (c) => {
  try {
    const userId = await c
      .req
      .query
      ("userId")

    if (!userId) {
      throw new HTTPException(400, { message: 'userId parameter is empty or not passed', })
    }

    const userFeeds = userFeedsTable.get(userId)

    if (!userFeeds) {
      throw new HTTPException(400, {
        message: 'no userFeeds for this user'
      })
    }

    const feeds = Array.from(userFeeds).map((userFeed) => feedsTable.get(userFeed))

    c.json({
      ok: true, body: {
        feeds
      }
    })

  } catch (error) {
    if (error instanceof HTTPException) throw error

    const message = error instanceof Error ? error.message : 'Request failed'
    throw new HTTPException(400, { message, cause: error })
    c.json({
      ok: false, body: {
        error
      }
    })
  }
})

app.post('/feed', async (c) => {
  try {
    const body = await c
      .req
      .json<{ userId?: string, rssLink?: string }>
      ()
    const rssLink = body['rssLink']
    const userId = body['userId']

    if (!rssLink) {
      throw new HTTPException(400, { message: 'RssLink parameter is empty or not passed', })
    }

    if (!userId) {
      throw new HTTPException(400, { message: 'userId parameter is empty or not passed', })
    }

    if (!feedsTable.has(rssLink)) {
      feedsTable.set(rssLink, { rssLink })
    }

    const userFeed = userFeedsTable.get(userId)

    if (!userFeed) {
      userFeedsTable.set(userId, new Set(rssLink))
    } else if (userFeed.has(rssLink)) {
      throw new HTTPException(400, { message: 'user already has this rssLink stored' })
    } else {
      userFeed.add(rssLink)
      userFeedsTable.set(userId, userFeed)
    }

    fetchUserFeed({ userId })

    return c.json({ ok: true })

  } catch (error) {
    if (error instanceof HTTPException) throw error

    const message = error instanceof Error ? error.message : 'Request failed'
    throw new HTTPException(400, { message, cause: error })
    c.json({
      ok: false, body: {
        error
      }
    })
  }

})


async function fetchUserFeed({ userId }: { userId: string }): Promise<void> {
  const userFeeds = userFeedsTable.get(userId)

  if (!userFeeds) {
    throw new HTTPException(400, {
      message: 'no userFeeds for this user'
    })
  }

  await Promise.all([userFeeds.forEach((userFeed) => fetchOneFeed({ rssLink: userFeed }))])
}

async function fetchOneFeed({ rssLink }: { rssLink: string }): Promise<void> {
  const feed = feedsTable.get(rssLink);

  if (!feed) {
    throw new HTTPException(404, {
      message: 'Feed not found',
    })
  }

  if (feed.lastFetchAt && feed.lastFetchAt.getTime() + FEED_FRESHNESS_INTERVAL < Date.now()) {
    // feed not ready for a refetch
    return
  }
  try {
    let feed = await parser.parseURL(rssLink);

    const newFeedObj = {
      rssLink,
      lastFetchAt: new Date(),
      feedTitle: feed.title,
    }

    feedsTable.set(rssLink, newFeedObj)

  } catch (error) {
    throw new HTTPException(400, {
      message: 'RssLink is not a valid RSS feed',
      cause: error,
    })
  }
}


serve({
  fetch: app.fetch,
  port: 3000
}, (info) => {
  console.log(`Server is running on http://localhost:${info.port}`)
})
