# YouTube Data API responses

Responses the `YouTubeOlderPosts` tests replay, in the shape the YouTube Data API v3 returns for `channels.list` (part `contentDetails`) and `playlistItems.list` (parts `snippet,contentDetails`), and its error bodies (`quotaExceeded`, `playlistNotFound`).

They were written from the API reference because no key was available when the reader was built. Replace them with live recordings once a key is set: `YOUTUBE_API_KEY=… pnpm --filter api exec tsx src/infrastructure/youtube/recordResponses.ts <channel id>` writes `channels.json`, `playlist-page-1.json` and `playlist-page-2.json` here, without the key. Keep the test expectations in step with the recorded videos.
