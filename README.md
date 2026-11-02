Roadmap (working on api layer so far)

next step: 
- 

it is done when:
- 

i was working on:
- 

bugs to validate:
- proper error handling on fetch
- source and post clean up links before saving
- crawler should skip sources with no followers
- first fetch posts shouldn't be unread
- allow only public http/https urls for rsslink
- rename raw rssLink to rawRssLink (to avoid ambiguity)
API Backlog
- unified error handling on domain level across all api part
- read/unread user post
- unsubscribe
- /feed/preview to preview rss feed posts before user subscribes to the source (with rate limiting)
- database integration 
- scheduled feed fetches with increasing intervals
- auth
- notifications and digests
- Kinds and Topics 

- read all posts from rss feed and not just latest ones. find possible solutions



Research
What does the system do?
- Parse RSS feeds in a timeline
Who are the users?
- People who want to get rid of apps with recommendation systems while still consuming some forms of content mindfully
What are the main processes?    
- Add RSS Sources and subscribe to them (one action for a user, but two in terms of domain logic)
- Preview Source Feed before saving (will count as first fetch so that we do not refetch next time)
- Organize Sources in Kinds and Topics
- Reading a Feed
- Get Notifications on New posts in a form of weekly/daily/specific Digests (do scheduling refetch)
What business rules exist?
- RSS link must be actually working one
- There might be rate limits, so we need to do as little requests to each origin as possible
- Direct fetch through rss link doesn't give us all posts - but those that were posted to rss feed by authors (typically most recent 10-20) - we will need to figure out how to fetch them all
What makes the business successful?
- Clean ui
- Mindful flow


Subdomains
- User management
- Sources management: organize in kinds and topics
- Subscription management: when to refetch and how to notify
- Posts crawler - scheduled jobs that crawls sources
- Notifications system - send notifications based on subscription settings
- Periodic digests - send digest notifications once a day/week


Ubiquitous Language
- User - entity - a reader with an account
- Source - entity - one rss address shared between all Users who follow it
- lastFetchAt - Sources's property - defines when was last fetch done to manage scheduled refetches and to know how fresh the data is.
- Subscription - entity - a User following a Source, also configuration by user
- Post - entity - one piece of content from a Source. has unique identifier. refetch updates existing post.
- UserPost - entity - user's post (since posts are shared same way as sources)
- Read/Unread - state for each UserPost - read marks automatically once user open a post, unread - only manually
- Kind - Sources's property - a predefined named set based on type of content (e.g. blogpost, video, podcast, etc)
- Topic - entity - nested folders for subscriptions (user's sources). e.g. Tech/Programming/Python -> some python author gose here
- Timeline - aggregate of sources + count of posts (so that we do not fetch all posts at once for a user)
- Feed - aggregate of posts for one source (when user clicks on a source. Timeline -> Feed -> UserPost)
- Digest - aggregate of posts for the past period (day/week)
- Notification - Digest notification OR notification on specific Subscription that User can set separately
