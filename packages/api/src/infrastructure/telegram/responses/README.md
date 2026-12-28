# Recorded Telegram pages

Recorded on 2026-12-23 from `t.me` without signing in, for Telegram's own channel, `@telegram`.

- `channel-1.html.txt`, `channel-2.html.txt`, `channel-3.html.txt`: the first, a middle and the last page of the public preview (`t.me/s/telegram`, `?before=<id>`), cut to a few messages and without scripts, icons, reactions and media tokens.
- `channel-empty.html.txt`: the page before the first message.
- `profile-channel.html.txt`, `profile-bot.html.txt`, `profile-missing.html.txt`: `t.me/<name>` for a channel, a bot and a name nobody uses. Telegram sends a reader there when a name has no preview.

They end in `.txt` because the localization check reads `.html` files as our own pages.

Forwards, replies, polls and other kinds of messages are written by hand in the tests, so no third party's posts are stored here.
