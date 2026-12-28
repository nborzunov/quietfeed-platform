-- Large Post list dataset for `postListPlans.ts` (speed evidence of #50).
-- `postListPlans.ts` runs it on an empty, migrated, disposable database (fixed ids).
--
-- * Reader `bench-reader`: 300 Subscriptions, each Source with 1,000 Posts
--   (1% undated). Their newest 5 Posts per Source are unread (1,500 rows), plus
--   400 Favorites, 200 Later and 100 playback positions; everything else has
--   no row (read by default). 100 of the Subscriptions are in one Topic.
-- * 10,000 other readers, each following 30 of the same 300 Sources
--   (overlapping) and 5 of 700 more Sources with 100 Posts each, with their
--   newest 3 Posts per Subscription unread and 5 Favorites each.

begin;

insert into users (id, email, created_at)
select 'bench-reader', 'bench-reader@example.com', now() - interval '400 days'
union all
select 'bench-other-' || n, 'bench-other-' || n || '@example.com', now() - interval '400 days'
from generate_series(1, 10000) n;

insert into sources (rss_link, title, kind, last_fetch_at)
select 'https://bench.example/s' || n || '.xml', 'Source ' || n,
       case when n % 3 = 0 then 'video' when n % 3 = 1 then null else 'podcast' end,
       now()
from generate_series(1, 1000) n;

-- Post k = 1 is the newest of its Source.
insert into posts (id, rss_link, title, link, pub_date, content, content_snippet, summary, discovered_at, length_seconds)
select 'bench-s' || s || '-p' || k,
       'https://bench.example/s' || s || '.xml',
       'Post ' || k || ' of Source ' || s,
       'https://bench.example/s' || s || '/' || k,
       case when k % 100 = 50 then null
            else now() - make_interval(hours => k * 6) - make_interval(mins => s) end,
       '<p><img src="https://bench.example/i/' || s || '-' || k || '.jpg">' || repeat('Lorem ipsum dolor sit amet. ', 20) || '</p>',
       repeat('Lorem ipsum dolor sit amet. ', 4),
       '',
       now() - make_interval(hours => k * 6),
       -- Every 10th length is unknown (#157).
       case when k % 10 > 0 then (s * 1000 + k) * 37 % 6000 + 1 end
from generate_series(1, 1000) s
cross join lateral generate_series(1, case when s <= 300 then 1000 else 100 end) k;

insert into topics (id, user_id, name) values ('bench-topic', 'bench-reader', 'Bench Topic');

insert into subscriptions (user_id, rss_link, subscribed_at, topic_id, position)
select 'bench-reader', 'https://bench.example/s' || s || '.xml', now() - interval '300 days',
       case when s <= 100 then 'bench-topic' end, s
from generate_series(1, 300) s;

-- Other readers: 30 of the reader's Sources (a sliding window, so they overlap) and 5 others.
insert into subscriptions (user_id, rss_link, subscribed_at)
select 'bench-other-' || u, 'https://bench.example/s' || (((u * 7 + i) % 300) + 1) || '.xml', now() - interval '300 days'
from generate_series(1, 10000) u, generate_series(0, 29) i
union all
select 'bench-other-' || u, 'https://bench.example/s' || (301 + ((u * 11 + i * 140) % 700)) || '.xml', now() - interval '300 days'
from generate_series(1, 10000) u, generate_series(0, 4) i;

-- The reader's stored states: only those that differ from the default.
insert into user_posts (user_id, post_id, rss_link, read_state, favorite_at, later_at,
                        playback_position, playback_duration, playback_updated_at)
select 'bench-reader', 'bench-s' || s || '-p' || k, 'https://bench.example/s' || s || '.xml',
       case when k <= 5 then 'unread' else 'read' end,
       case when k between 6 and 1000 and (s * 1000 + k) % 743 = 0 then now() - make_interval(mins => s * 7 + k) end,
       case when k between 6 and 1000 and (s * 1000 + k) % 1487 = 1 then now() - make_interval(mins => s * 5 + k) end,
       case when k between 6 and 1000 and (s * 1000 + k) % 2969 = 2 then 60 end,
       case when k between 6 and 1000 and (s * 1000 + k) % 2969 = 2 then 600 end,
       case when k between 6 and 1000 and (s * 1000 + k) % 2969 = 2 then now() end
from generate_series(1, 300) s, generate_series(1, 1000) k
where k <= 5
   or (s * 1000 + k) % 743 = 0
   or (s * 1000 + k) % 1487 = 1
   or (s * 1000 + k) % 2969 = 2;

-- Muted Posts (#74): every 20th, more than a rule that is worth keeping mutes.
insert into user_posts (user_id, post_id, rss_link, read_state, muted_at, mute_reason)
select 'bench-reader', 'bench-s' || s || '-p' || k, 'https://bench.example/s' || s || '.xml',
       'read', now() - make_interval(mins => k), 'short'
from generate_series(1, 300) s, generate_series(20, 1000, 20) k
on conflict do nothing;

-- Other readers' unread Posts (newest 3 of each Subscription) and Favorites.
insert into user_posts (user_id, post_id, rss_link, read_state, favorite_at)
select sub.user_id, 'bench-' || substring(sub.rss_link from 'bench.example/(s[0-9]+)') || '-p' || k,
       sub.rss_link, 'unread', null
from subscriptions sub, generate_series(1, 3) k
where sub.user_id like 'bench-other-%'
on conflict do nothing;

insert into user_posts (user_id, post_id, rss_link, read_state, favorite_at)
select 'bench-other-' || u, 'bench-s' || s || '-p' || (100 + u % 800), 'https://bench.example/s' || s || '.xml', 'read', now() - make_interval(mins => u)
from generate_series(1, 10000) u
cross join lateral (select ((u * 13 + i * 61) % 300) + 1 as s from generate_series(0, 4) i) picked
on conflict do nothing;

commit;
analyze;
