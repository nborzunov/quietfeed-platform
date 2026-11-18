Roadmap

next step: 
- 

it is done when:
- 

i was working on:
- 

bugs to validate:
-

Backlog
- Scheduled feed increasing intervals
- Digests
- Notifications
- Topics 
- Export data
- Localization
- First deploy
- Shared auth layer across other pet projects
- Sources sorting and filtering
- Posts sorting and filtering
- Manual refresh for a source (with cooldown)
- Optimize db queries and inserts
- Favorite posts (bookmark)
- Let's call Sources as Subscriptions on UI (for simplicity for end users)



Already implemented:
- Auth
- RSS Feed: Posts, Spotify Podcasts, Youtube Videos
- Kinds of Sources: Posts, Videos, Podcasts
- Scheduled rss fetches with rate limiting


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
- Source - entity - one feed shared between all Users who follow it. The address is an RSS link, a YouTube channel, or a Spotify show
- lastFetchAt - Sources's property - defines when was last fetch done to manage scheduled refetches and to know how fresh the data is.
- Subscription - entity - a User following a Source, also configuration by user
- Post - entity - one piece of content from a Source. has unique identifier. refetch updates existing post.
- UserPost - entity - user's post (since posts are shared same way as sources)
- Read/Unread - state for each UserPost - read marks automatically once user open a post, unread - only manually
- Kind - Source's property - video for a YouTube channel, podcast for a Spotify show, posts for an RSS source
- Topic - entity - nested folders for subscriptions (user's sources). e.g. Tech/Programming/Python -> some python author gose here
- Timeline - aggregate of sources + count of posts (so that we do not fetch all posts at once for a user)
- Feed - aggregate of posts for one source (when user clicks on a source. Timeline -> Feed -> UserPost)
- Digest - aggregate of posts for the past period (day/week)
- Notification - Digest notification OR notification on specific Subscription that User can set separately
