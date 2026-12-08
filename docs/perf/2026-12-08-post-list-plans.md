# Post list plans (#50)

PostgreSQL 18.7 (Debian 18.7-1.pgdg13+5) on x86_64-pc-linux-gnu, compiled by gcc (Debian 14.2.0-19) 14.2.0, 64-bit. 10001 users, 350300 Subscriptions, 370000 Posts, 1102205 per-user rows (2205 of them the measured reader's). Seed: `packages/api/src/bench/postListSeed.sql`.

Reproduce on a disposable PostgreSQL database: `BENCH_DATABASE_URL=postgres://… pnpm --filter api exec node --import tsx src/bench/postListPlans.ts`. Measured on a local Docker container (shared_buffers 512MB, warm cache) on 2026-12-08, not production.

**What the plans show.** New posts and the Topic are a per-Source merge: a `Nested Loop` over the reader's active Subscriptions in scope (300 and 100 loops), each running a `Limit` over its own Source through `user_posts_user_id_unread_idx`, then one top-N sort of those candidates (about 500 rows here) cut to 51. A Subscription without the Unread filter reads its Source through `Index Scan Backward using posts_rss_link_published_idx` with the keyset cursor in the index condition, so page 20 reads 50 index entries, not the 1,000 Posts; the Post rows read as read without a per-user row (`user_posts_pkey` finds none). Favorites read the reader's rows through `user_posts_user_id_favorite_at_idx`. No plan scans or sorts every Post, and no list depends on how many Posts a Source has. The cost of New posts and Topic pages grows with the number of Subscriptions times the page size (bounded per Source by its unread rows).

## New posts

1500 Posts in the list. Times are the median and 95th percentile of 15 runs of the repository call, including the round trip.

- Count (first page only): 6.8 ms median, 7.3 ms p95
- First page: 50 rows, 7.9 ms median, 8.0 ms p95
- Deep page (page 21): 50 rows, 7.7 ms median, 8.0 ms p95

### New posts: First page

```
Nested Loop Left Join (actual time=6.219..6.703 rows=51.00 loops=1)
  Buffers: shared hit=7794
  ->  Nested Loop (actual time=6.208..6.494 rows=51.00 loops=1)
        Buffers: shared hit=7590
        ->  Nested Loop (actual time=6.202..6.354 rows=51.00 loops=1)
              Buffers: shared hit=7437
              ->  Limit (actual time=6.195..6.200 rows=51.00 loops=1)
                    Buffers: shared hit=7233
                    ->  Sort (actual time=6.194..6.197 rows=51.00 loops=1)
                          Sort Key: (COALESCE(posts_1.pub_date, '-infinity'::timestamp with time zone)) DESC, posts_1.id DESC
                          Sort Method: top-N heapsort  Memory: 30kB
                          Buffers: shared hit=7233
                          ->  Nested Loop (actual time=0.187..6.092 rows=1500.00 loops=1)
                                Buffers: shared hit=7233
                                ->  Hash Join (actual time=0.152..0.228 rows=300.00 loops=1)
                                      Hash Cond: (subscriptions.rss_link = sources_1.rss_link)
                                      Buffers: shared hit=19
                                      ->  Bitmap Heap Scan on subscriptions (actual time=0.014..0.040 rows=300.00 loops=1)
                                            Recheck Cond: (user_id = 'bench-reader'::text)
                                            Filter: (removed_at IS NULL)
                                            Heap Blocks: exact=4
                                            Buffers: shared hit=8
                                            ->  Bitmap Index Scan on subscriptions_user_id_topic_id_idx (actual time=0.009..0.009 rows=300.00 loops=1)
                                                  Index Cond: (user_id = 'bench-reader'::text)
                                                  Index Searches: 1
                                                  Buffers: shared hit=4
                                      ->  Hash (actual time=0.131..0.132 rows=1000.00 loops=1)
                                            Buckets: 1024  Batches: 1  Memory Usage: 70kB
                                            Buffers: shared hit=11
                                            ->  Seq Scan on sources sources_1 (actual time=0.003..0.045 rows=1000.00 loops=1)
                                                  Buffers: shared hit=11
                                ->  Memoize (actual time=0.018..0.019 rows=5.00 loops=300)
                                      Cache Key: subscriptions.rss_link
                                      Cache Mode: binary
                                      Hits: 0  Misses: 300  Evictions: 0  Overflows: 0  Memory Usage: 110kB
                                      Buffers: shared hit=7214
                                      ->  Limit (actual time=0.018..0.018 rows=5.00 loops=300)
                                            Buffers: shared hit=7214
                                            ->  Sort (actual time=0.018..0.018 rows=5.00 loops=300)
                                                  Sort Key: (COALESCE(posts_1.pub_date, '-infinity'::timestamp with time zone)) DESC, posts_1.id DESC
                                                  Sort Method: quicksort  Memory: 25kB
                                                  Buffers: shared hit=7214
                                                  ->  Nested Loop (actual time=0.006..0.017 rows=5.00 loops=300)
                                                        Buffers: shared hit=7214
                                                        ->  Index Scan using user_posts_user_id_unread_idx on user_posts user_posts_1 (actual time=0.003..0.003 rows=5.00 loops=300)
                                                              Index Cond: ((user_id = 'bench-reader'::text) AND (rss_link = subscriptions.rss_link))
                                                              Index Searches: 300
                                                              Buffers: shared hit=1214
                                                        ->  Index Scan using posts_id_rss_link_unique on posts posts_1 (actual time=0.003..0.003 rows=1.00 loops=1500)
                                                              Index Cond: (id = user_posts_1.post_id)
                                                              Index Searches: 1500
                                                              Buffers: shared hit=6000
              ->  Index Scan using posts_id_rss_link_unique on posts (actual time=0.003..0.003 rows=1.00 loops=51)
                    Index Cond: (id = posts_1.id)
                    Index Searches: 51
                    Buffers: shared hit=204
        ->  Index Scan using sources_pkey on sources (actual time=0.002..0.002 rows=1.00 loops=51)
              Index Cond: (rss_link = posts.rss_link)
              Index Searches: 51
              Buffers: shared hit=153
  ->  Index Scan using user_posts_pkey on user_posts (actual time=0.002..0.002 rows=1.00 loops=51)
        Index Cond: ((user_id = 'bench-reader'::text) AND (post_id = posts.id))
        Index Searches: 51
        Buffers: shared hit=204
Planning:
  Buffers: shared hit=77
Planning Time: 0.813 ms
Execution Time: 6.758 ms
```

### New posts: Deep page (page 21)

```
Nested Loop Left Join (actual time=6.068..6.621 rows=51.00 loops=1)
  Buffers: shared hit=7794
  ->  Nested Loop (actual time=6.059..6.398 rows=51.00 loops=1)
        Buffers: shared hit=7590
        ->  Nested Loop (actual time=6.051..6.203 rows=51.00 loops=1)
              Buffers: shared hit=7437
              ->  Limit (actual time=6.045..6.051 rows=51.00 loops=1)
                    Buffers: shared hit=7233
                    ->  Sort (actual time=6.044..6.048 rows=51.00 loops=1)
                          Sort Key: (COALESCE(posts_1.pub_date, '-infinity'::timestamp with time zone)) DESC, posts_1.id DESC
                          Sort Method: top-N heapsort  Memory: 28kB
                          Buffers: shared hit=7233
                          ->  Nested Loop (actual time=0.186..6.000 rows=500.00 loops=1)
                                Buffers: shared hit=7233
                                ->  Hash Join (actual time=0.152..0.226 rows=300.00 loops=1)
                                      Hash Cond: (subscriptions.rss_link = sources_1.rss_link)
                                      Buffers: shared hit=19
                                      ->  Bitmap Heap Scan on subscriptions (actual time=0.015..0.039 rows=300.00 loops=1)
                                            Recheck Cond: (user_id = 'bench-reader'::text)
                                            Filter: (removed_at IS NULL)
                                            Heap Blocks: exact=4
                                            Buffers: shared hit=8
                                            ->  Bitmap Index Scan on subscriptions_user_id_topic_id_idx (actual time=0.009..0.009 rows=300.00 loops=1)
                                                  Index Cond: (user_id = 'bench-reader'::text)
                                                  Index Searches: 1
                                                  Buffers: shared hit=4
                                      ->  Hash (actual time=0.132..0.132 rows=1000.00 loops=1)
                                            Buckets: 1024  Batches: 1  Memory Usage: 70kB
                                            Buffers: shared hit=11
                                            ->  Seq Scan on sources sources_1 (actual time=0.003..0.045 rows=1000.00 loops=1)
                                                  Buffers: shared hit=11
                                ->  Memoize (actual time=0.019..0.019 rows=1.67 loops=300)
                                      Cache Key: subscriptions.rss_link
                                      Cache Mode: binary
                                      Hits: 0  Misses: 300  Evictions: 0  Overflows: 0  Memory Usage: 56kB
                                      Buffers: shared hit=7214
                                      ->  Limit (actual time=0.018..0.019 rows=1.67 loops=300)
                                            Buffers: shared hit=7214
                                            ->  Sort (actual time=0.018..0.018 rows=1.67 loops=300)
                                                  Sort Key: (COALESCE(posts_1.pub_date, '-infinity'::timestamp with time zone)) DESC, posts_1.id DESC
                                                  Sort Method: quicksort  Memory: 25kB
                                                  Buffers: shared hit=7214
                                                  ->  Nested Loop (actual time=0.016..0.018 rows=1.67 loops=300)
                                                        Buffers: shared hit=7214
                                                        ->  Index Scan using user_posts_user_id_unread_idx on user_posts user_posts_1 (actual time=0.003..0.003 rows=5.00 loops=300)
                                                              Index Cond: ((user_id = 'bench-reader'::text) AND (rss_link = subscriptions.rss_link))
                                                              Index Searches: 300
                                                              Buffers: shared hit=1214
                                                        ->  Index Scan using posts_id_rss_link_unique on posts posts_1 (actual time=0.003..0.003 rows=0.33 loops=1500)
                                                              Index Cond: (id = user_posts_1.post_id)
                                                              Filter: (ROW(COALESCE(pub_date, '-infinity'::timestamp with time zone), id) < ROW('2026-12-07 08:34:45.448+00'::timestamp with time zone, 'bench-s100-p4'::text))
                                                              Rows Removed by Filter: 1
                                                              Index Searches: 1500
                                                              Buffers: shared hit=6000
              ->  Index Scan using posts_id_rss_link_unique on posts (actual time=0.003..0.003 rows=1.00 loops=51)
                    Index Cond: (id = posts_1.id)
                    Index Searches: 51
                    Buffers: shared hit=204
        ->  Index Scan using sources_pkey on sources (actual time=0.004..0.004 rows=1.00 loops=51)
              Index Cond: (rss_link = posts.rss_link)
              Index Searches: 51
              Buffers: shared hit=153
  ->  Index Scan using user_posts_pkey on user_posts (actual time=0.002..0.002 rows=1.00 loops=51)
        Index Cond: ((user_id = 'bench-reader'::text) AND (post_id = posts.id))
        Index Searches: 51
        Buffers: shared hit=204
Planning:
  Buffers: shared hit=77
Planning Time: 0.880 ms
Execution Time: 6.677 ms
```

### New posts: count

```
Aggregate (actual time=6.872..6.873 rows=1.00 loops=1)
  Buffers: shared hit=7233
  ->  Hash Join (actual time=0.161..6.794 rows=1500.00 loops=1)
        Hash Cond: (posts.rss_link = sources.rss_link)
        Buffers: shared hit=7233
        ->  Nested Loop (actual time=0.020..6.405 rows=1500.00 loops=1)
              Buffers: shared hit=7222
              ->  Nested Loop (actual time=0.016..1.566 rows=1500.00 loops=1)
                    Buffers: shared hit=1222
                    ->  Bitmap Heap Scan on subscriptions (actual time=0.010..0.034 rows=300.00 loops=1)
                          Recheck Cond: (user_id = 'bench-reader'::text)
                          Filter: (removed_at IS NULL)
                          Heap Blocks: exact=4
                          Buffers: shared hit=8
                          ->  Bitmap Index Scan on subscriptions_user_id_topic_id_idx (actual time=0.006..0.006 rows=300.00 loops=1)
                                Index Cond: (user_id = 'bench-reader'::text)
                                Index Searches: 1
                                Buffers: shared hit=4
                    ->  Memoize (actual time=0.003..0.005 rows=5.00 loops=300)
                          Cache Key: subscriptions.rss_link
                          Cache Mode: logical
                          Hits: 0  Misses: 300  Evictions: 0  Overflows: 0  Memory Usage: 159kB
                          Buffers: shared hit=1214
                          ->  Index Scan using user_posts_user_id_unread_idx on user_posts (actual time=0.003..0.004 rows=5.00 loops=300)
                                Index Cond: ((user_id = 'bench-reader'::text) AND (rss_link = subscriptions.rss_link))
                                Index Searches: 300
                                Buffers: shared hit=1214
              ->  Index Scan using posts_pkey on posts (actual time=0.003..0.003 rows=1.00 loops=1500)
                    Index Cond: (id = user_posts.post_id)
                    Index Searches: 1500
                    Buffers: shared hit=6000
        ->  Hash (actual time=0.139..0.139 rows=1000.00 loops=1)
              Buckets: 1024  Batches: 1  Memory Usage: 70kB
              Buffers: shared hit=11
              ->  Seq Scan on sources (actual time=0.006..0.049 rows=1000.00 loops=1)
                    Buffers: shared hit=11
Planning:
  Buffers: shared hit=31
Planning Time: 0.656 ms
Execution Time: 6.887 ms
```

## A Subscription (1,000 Posts)

1000 Posts in the list. Times are the median and 95th percentile of 15 runs of the repository call, including the round trip.

- Count (first page only): 0.4 ms median, 0.7 ms p95
- First page: 50 rows, 1.9 ms median, 2.0 ms p95
- Deep page (page 20): 50 rows, 1.9 ms median, 2.1 ms p95

### A Subscription (1,000 Posts): First page

```
Nested Loop Left Join (actual time=0.071..0.528 rows=51.00 loops=1)
  Buffers: shared hit=532
  ->  Nested Loop (actual time=0.061..0.332 rows=51.00 loops=1)
        Buffers: shared hit=374
        ->  Nested Loop (actual time=0.055..0.197 rows=51.00 loops=1)
              Buffers: shared hit=221
              ->  Limit (actual time=0.049..0.053 rows=51.00 loops=1)
                    Buffers: shared hit=17
                    ->  Sort (actual time=0.048..0.050 rows=51.00 loops=1)
                          Sort Key: (COALESCE(posts_1.pub_date, '-infinity'::timestamp with time zone)) DESC, posts_1.id DESC
                          Sort Method: quicksort  Memory: 28kB
                          Buffers: shared hit=17
                          ->  Nested Loop (actual time=0.028..0.042 rows=51.00 loops=1)
                                Buffers: shared hit=17
                                ->  Nested Loop (actual time=0.016..0.016 rows=1.00 loops=1)
                                      Buffers: shared hit=7
                                      ->  Index Scan using subscriptions_pkey on subscriptions (actual time=0.008..0.008 rows=1.00 loops=1)
                                            Index Cond: ((user_id = 'bench-reader'::text) AND (rss_link = 'https://bench.example/s1.xml'::text))
                                            Filter: (removed_at IS NULL)
                                            Index Searches: 1
                                            Buffers: shared hit=4
                                      ->  Index Only Scan using sources_pkey on sources sources_1 (actual time=0.007..0.008 rows=1.00 loops=1)
                                            Index Cond: (rss_link = 'https://bench.example/s1.xml'::text)
                                            Heap Fetches: 1
                                            Index Searches: 1
                                            Buffers: shared hit=3
                                ->  Limit (actual time=0.012..0.022 rows=51.00 loops=1)
                                      Buffers: shared hit=10
                                      ->  Index Scan Backward using posts_rss_link_published_idx on posts posts_1 (actual time=0.012..0.020 rows=51.00 loops=1)
                                            Index Cond: (rss_link = subscriptions.rss_link)
                                            Index Searches: 1
                                            Buffers: shared hit=10
              ->  Index Scan using posts_id_rss_link_unique on posts (actual time=0.003..0.003 rows=1.00 loops=51)
                    Index Cond: (id = posts_1.id)
                    Index Searches: 51
                    Buffers: shared hit=204
        ->  Index Scan using sources_pkey on sources (actual time=0.002..0.002 rows=1.00 loops=51)
              Index Cond: (rss_link = posts.rss_link)
              Index Searches: 51
              Buffers: shared hit=153
  ->  Index Scan using user_posts_pkey on user_posts (actual time=0.002..0.002 rows=0.10 loops=51)
        Index Cond: ((user_id = 'bench-reader'::text) AND (post_id = posts.id))
        Index Searches: 51
        Buffers: shared hit=158
Planning:
  Buffers: shared hit=47
Planning Time: 0.501 ms
Execution Time: 0.569 ms
```

### A Subscription (1,000 Posts): Deep page (page 20)

```
Nested Loop Left Join (actual time=0.069..0.516 rows=50.00 loops=1)
  Buffers: shared hit=527
  ->  Nested Loop (actual time=0.057..0.321 rows=50.00 loops=1)
        Buffers: shared hit=377
        ->  Nested Loop (actual time=0.052..0.185 rows=50.00 loops=1)
              Buffers: shared hit=227
              ->  Limit (actual time=0.045..0.050 rows=50.00 loops=1)
                    Buffers: shared hit=27
                    ->  Sort (actual time=0.044..0.047 rows=50.00 loops=1)
                          Sort Key: (COALESCE(posts_1.pub_date, '-infinity'::timestamp with time zone)) DESC, posts_1.id DESC
                          Sort Method: quicksort  Memory: 28kB
                          Buffers: shared hit=27
                          ->  Nested Loop (actual time=0.024..0.038 rows=50.00 loops=1)
                                Buffers: shared hit=27
                                ->  Nested Loop (actual time=0.015..0.016 rows=1.00 loops=1)
                                      Buffers: shared hit=7
                                      ->  Index Scan using subscriptions_pkey on subscriptions (actual time=0.009..0.009 rows=1.00 loops=1)
                                            Index Cond: ((user_id = 'bench-reader'::text) AND (rss_link = 'https://bench.example/s1.xml'::text))
                                            Filter: (removed_at IS NULL)
                                            Index Searches: 1
                                            Buffers: shared hit=4
                                      ->  Index Only Scan using sources_pkey on sources sources_1 (actual time=0.006..0.007 rows=1.00 loops=1)
                                            Index Cond: (rss_link = 'https://bench.example/s1.xml'::text)
                                            Heap Fetches: 1
                                            Index Searches: 1
                                            Buffers: shared hit=3
                                ->  Limit (actual time=0.008..0.019 rows=50.00 loops=1)
                                      Buffers: shared hit=20
                                      ->  Index Scan Backward using posts_rss_link_published_idx on posts posts_1 (actual time=0.007..0.016 rows=50.00 loops=1)
                                            Index Cond: ((rss_link = subscriptions.rss_link) AND (ROW(COALESCE(pub_date, '-infinity'::timestamp with time zone), id) < ROW('2026-04-12 10:13:45.448+00'::timestamp with time zone, 'bench-s1-p960'::text)))
                                            Index Searches: 1
                                            Buffers: shared hit=20
              ->  Index Scan using posts_id_rss_link_unique on posts (actual time=0.002..0.002 rows=1.00 loops=50)
                    Index Cond: (id = posts_1.id)
                    Index Searches: 50
                    Buffers: shared hit=200
        ->  Index Scan using sources_pkey on sources (actual time=0.002..0.002 rows=1.00 loops=50)
              Index Cond: (rss_link = posts.rss_link)
              Index Searches: 50
              Buffers: shared hit=150
  ->  Index Scan using user_posts_pkey on user_posts (actual time=0.002..0.002 rows=0.00 loops=50)
        Index Cond: ((user_id = 'bench-reader'::text) AND (post_id = posts.id))
        Index Searches: 50
        Buffers: shared hit=150
Planning:
  Buffers: shared hit=47
Planning Time: 0.556 ms
Execution Time: 0.563 ms
```

### A Subscription (1,000 Posts): count

```
Aggregate (actual time=0.128..0.128 rows=1.00 loops=1)
  Buffers: shared hit=11
  ->  Nested Loop (actual time=0.015..0.099 rows=1000.00 loops=1)
        Buffers: shared hit=11
        ->  Nested Loop (actual time=0.010..0.011 rows=1.00 loops=1)
              Buffers: shared hit=7
              ->  Index Scan using subscriptions_pkey on subscriptions (actual time=0.007..0.007 rows=1.00 loops=1)
                    Index Cond: ((user_id = 'bench-reader'::text) AND (rss_link = 'https://bench.example/s1.xml'::text))
                    Filter: (removed_at IS NULL)
                    Index Searches: 1
                    Buffers: shared hit=4
              ->  Index Only Scan using sources_pkey on sources (actual time=0.003..0.003 rows=1.00 loops=1)
                    Index Cond: (rss_link = 'https://bench.example/s1.xml'::text)
                    Heap Fetches: 1
                    Index Searches: 1
                    Buffers: shared hit=3
        ->  Index Only Scan using posts_rss_link_idx on posts (actual time=0.005..0.039 rows=1000.00 loops=1)
              Index Cond: (rss_link = 'https://bench.example/s1.xml'::text)
              Heap Fetches: 0
              Index Searches: 1
              Buffers: shared hit=4
Planning:
  Buffers: shared hit=1
Planning Time: 0.064 ms
Execution Time: 0.136 ms
```

## A Subscription, Unread filter

5 Posts in the list. Times are the median and 95th percentile of 15 runs of the repository call, including the round trip.

- Count (first page only): 0.7 ms median, 0.9 ms p95
- First page: 5 rows, 1.4 ms median, 1.4 ms p95

### A Subscription, Unread filter: First page

```
Nested Loop Left Join (actual time=0.068..0.108 rows=5.00 loops=1)
  Buffers: shared hit=86
  ->  Nested Loop (actual time=0.059..0.082 rows=5.00 loops=1)
        Buffers: shared hit=66
        ->  Nested Loop (actual time=0.053..0.066 rows=5.00 loops=1)
              Buffers: shared hit=51
              ->  Limit (actual time=0.048..0.049 rows=5.00 loops=1)
                    Buffers: shared hit=31
                    ->  Sort (actual time=0.048..0.049 rows=5.00 loops=1)
                          Sort Key: (COALESCE(posts_1.pub_date, '-infinity'::timestamp with time zone)) DESC, posts_1.id DESC
                          Sort Method: quicksort  Memory: 25kB
                          Buffers: shared hit=31
                          ->  Nested Loop (actual time=0.044..0.046 rows=5.00 loops=1)
                                Buffers: shared hit=31
                                ->  Nested Loop (actual time=0.015..0.016 rows=1.00 loops=1)
                                      Buffers: shared hit=7
                                      ->  Index Scan using subscriptions_pkey on subscriptions (actual time=0.008..0.008 rows=1.00 loops=1)
                                            Index Cond: ((user_id = 'bench-reader'::text) AND (rss_link = 'https://bench.example/s1.xml'::text))
                                            Filter: (removed_at IS NULL)
                                            Index Searches: 1
                                            Buffers: shared hit=4
                                      ->  Index Only Scan using sources_pkey on sources sources_1 (actual time=0.007..0.007 rows=1.00 loops=1)
                                            Index Cond: (rss_link = 'https://bench.example/s1.xml'::text)
                                            Heap Fetches: 1
                                            Index Searches: 1
                                            Buffers: shared hit=3
                                ->  Limit (actual time=0.028..0.029 rows=5.00 loops=1)
                                      Buffers: shared hit=24
                                      ->  Sort (actual time=0.028..0.029 rows=5.00 loops=1)
                                            Sort Key: (COALESCE(posts_1.pub_date, '-infinity'::timestamp with time zone)) DESC, posts_1.id DESC
                                            Sort Method: quicksort  Memory: 25kB
                                            Buffers: shared hit=24
                                            ->  Nested Loop (actual time=0.014..0.026 rows=5.00 loops=1)
                                                  Buffers: shared hit=24
                                                  ->  Index Scan using user_posts_user_id_unread_idx on user_posts user_posts_1 (actual time=0.007..0.008 rows=5.00 loops=1)
                                                        Index Cond: ((user_id = 'bench-reader'::text) AND (rss_link = subscriptions.rss_link))
                                                        Index Searches: 1
                                                        Buffers: shared hit=4
                                                  ->  Index Scan using posts_id_rss_link_unique on posts posts_1 (actual time=0.003..0.003 rows=1.00 loops=5)
                                                        Index Cond: (id = user_posts_1.post_id)
                                                        Index Searches: 5
                                                        Buffers: shared hit=20
              ->  Index Scan using posts_id_rss_link_unique on posts (actual time=0.003..0.003 rows=1.00 loops=5)
                    Index Cond: (id = posts_1.id)
                    Index Searches: 5
                    Buffers: shared hit=20
        ->  Index Scan using sources_pkey on sources (actual time=0.003..0.003 rows=1.00 loops=5)
              Index Cond: (rss_link = posts.rss_link)
              Index Searches: 5
              Buffers: shared hit=15
  ->  Index Scan using user_posts_pkey on user_posts (actual time=0.003..0.003 rows=1.00 loops=5)
        Index Cond: ((user_id = 'bench-reader'::text) AND (post_id = posts.id))
        Index Searches: 5
        Buffers: shared hit=20
Planning:
  Buffers: shared hit=63
Planning Time: 0.696 ms
Execution Time: 0.152 ms
```

### A Subscription, Unread filter: count

```
Aggregate (actual time=0.057..0.058 rows=1.00 loops=1)
  Buffers: shared hit=55
  ->  Nested Loop (actual time=0.017..0.056 rows=5.00 loops=1)
        Buffers: shared hit=55
        ->  Nested Loop (actual time=0.012..0.035 rows=5.00 loops=1)
              Buffers: shared hit=35
              ->  Nested Loop (actual time=0.009..0.021 rows=5.00 loops=1)
                    Buffers: shared hit=20
                    ->  Index Scan using user_posts_user_id_unread_idx on user_posts (actual time=0.005..0.005 rows=5.00 loops=1)
                          Index Cond: ((user_id = 'bench-reader'::text) AND (rss_link = 'https://bench.example/s1.xml'::text))
                          Index Searches: 1
                          Buffers: shared hit=4
                    ->  Index Only Scan using posts_id_rss_link_unique on posts (actual time=0.003..0.003 rows=1.00 loops=5)
                          Index Cond: (id = user_posts.post_id)
                          Heap Fetches: 0
                          Index Searches: 5
                          Buffers: shared hit=16
              ->  Index Only Scan using sources_pkey on sources (actual time=0.002..0.002 rows=1.00 loops=5)
                    Index Cond: (rss_link = posts.rss_link)
                    Heap Fetches: 5
                    Index Searches: 5
                    Buffers: shared hit=15
        ->  Index Scan using subscriptions_pkey on subscriptions (actual time=0.004..0.004 rows=1.00 loops=5)
              Index Cond: ((user_id = 'bench-reader'::text) AND (rss_link = 'https://bench.example/s1.xml'::text))
              Filter: (removed_at IS NULL)
              Index Searches: 5
              Buffers: shared hit=20
Planning:
  Buffers: shared hit=23
Planning Time: 0.300 ms
Execution Time: 0.068 ms
```

## A Topic (100 Subscriptions)

500 Posts in the list. Times are the median and 95th percentile of 15 runs of the repository call, including the round trip.

- Count (first page only): 4.4 ms median, 4.6 ms p95
- First page: 50 rows, 4.9 ms median, 5.1 ms p95
- Deep page (page 10): 50 rows, 4.7 ms median, 5.2 ms p95

### A Topic (100 Subscriptions): First page

```
Nested Loop Left Join (actual time=2.481..3.032 rows=51.00 loops=1)
  Buffers: shared hit=2992
  ->  Nested Loop (actual time=2.471..2.762 rows=51.00 loops=1)
        Buffers: shared hit=2788
        ->  Nested Loop (actual time=2.466..2.619 rows=51.00 loops=1)
              Buffers: shared hit=2635
              ->  Limit (actual time=2.459..2.465 rows=51.00 loops=1)
                    Buffers: shared hit=2431
                    ->  Sort (actual time=2.459..2.462 rows=51.00 loops=1)
                          Sort Key: (COALESCE(posts_1.pub_date, '-infinity'::timestamp with time zone)) DESC, posts_1.id DESC
                          Sort Method: top-N heapsort  Memory: 30kB
                          Buffers: shared hit=2431
                          ->  Hash Join (actual time=0.377..2.416 rows=500.00 loops=1)
                                Hash Cond: (subscriptions.rss_link = sources_1.rss_link)
                                Buffers: shared hit=2431
                                ->  Nested Loop (actual time=0.202..2.179 rows=500.00 loops=1)
                                      Buffers: shared hit=2420
                                      ->  Index Scan using subscriptions_pkey on subscriptions (actual time=0.172..0.234 rows=100.00 loops=1)
                                            Index Cond: ((user_id = 'bench-reader'::text) AND (rss_link = ANY ('{https://bench.example/s1.xml,https://bench.example/s2.xml,https://bench.example/s3.xml,https://bench.example/s4.xml,https://bench.example/s5.xml,https://bench.example/s6.xml,https://bench.example/s7.xml,https://bench.example/s8.xml,https://bench.example/s9.xml,https://bench.example/s10.xml,https://bench.example/s11.xml,https://bench.example/s12.xml,https://bench.example/s13.xml,https://bench.example/s14.xml,https://bench.example/s15.xml,https://bench.example/s16.xml,https://bench.example/s17.xml,https://bench.example/s18.xml,https://bench.example/s19.xml,https://bench.example/s20.xml,https://bench.example/s21.xml,https://bench.example/s22.xml,https://bench.example/s23.xml,https://bench.example/s24.xml,https://bench.example/s25.xml,https://bench.example/s26.xml,https://bench.example/s27.xml,https://bench.example/s28.xml,https://bench.example/s29.xml,https://bench.example/s30.xml,https://bench.example/s31.xml,https://bench.example/s32.xml,https://bench.example/s33.xml,https://bench.example/s34.xml,https://bench.example/s35.xml,https://bench.example/s36.xml,https://bench.example/s37.xml,https://bench.example/s38.xml,https://bench.example/s39.xml,https://bench.example/s40.xml,https://bench.example/s41.xml,https://bench.example/s42.xml,https://bench.example/s43.xml,https://bench.example/s44.xml,https://bench.example/s45.xml,https://bench.example/s46.xml,https://bench.example/s47.xml,https://bench.example/s48.xml,https://bench.example/s49.xml,https://bench.example/s50.xml,https://bench.example/s51.xml,https://bench.example/s52.xml,https://bench.example/s53.xml,https://bench.example/s54.xml,https://bench.example/s55.xml,https://bench.example/s56.xml,https://bench.example/s57.xml,https://bench.example/s58.xml,https://bench.example/s59.xml,https://bench.example/s60.xml,https://bench.example/s61.xml,https://bench.example/s62.xml,https://bench.example/s63.xml,https://bench.example/s64.xml,https://bench.example/s65.xml,https://bench.example/s66.xml,https://bench.example/s67.xml,https://bench.example/s68.xml,https://bench.example/s69.xml,https://bench.example/s70.xml,https://bench.example/s71.xml,https://bench.example/s72.xml,https://bench.example/s73.xml,https://bench.example/s74.xml,https://bench.example/s75.xml,https://bench.example/s76.xml,https://bench.example/s77.xml,https://bench.example/s78.xml,https://bench.example/s79.xml,https://bench.example/s80.xml,https://bench.example/s81.xml,https://bench.example/s82.xml,https://bench.example/s83.xml,https://bench.example/s84.xml,https://bench.example/s85.xml,https://bench.example/s86.xml,https://bench.example/s87.xml,https://bench.example/s88.xml,https://bench.example/s89.xml,https://bench.example/s90.xml,https://bench.example/s91.xml,https://bench.example/s92.xml,https://bench.example/s93.xml,https://bench.example/s94.xml,https://bench.example/s95.xml,https://bench.example/s96.xml,https://bench.example/s97.xml,https://bench.example/s98.xml,https://bench.example/s99.xml,https://bench.example/s100.xml}'::text[])))
                                            Filter: (removed_at IS NULL)
                                            Index Searches: 2
                                            Buffers: shared hit=16
                                      ->  Memoize (actual time=0.018..0.019 rows=5.00 loops=100)
                                            Cache Key: subscriptions.rss_link
                                            Cache Mode: binary
                                            Hits: 0  Misses: 100  Evictions: 0  Overflows: 0  Memory Usage: 37kB
                                            Buffers: shared hit=2404
                                            ->  Limit (actual time=0.018..0.018 rows=5.00 loops=100)
                                                  Buffers: shared hit=2404
                                                  ->  Sort (actual time=0.018..0.018 rows=5.00 loops=100)
                                                        Sort Key: (COALESCE(posts_1.pub_date, '-infinity'::timestamp with time zone)) DESC, posts_1.id DESC
                                                        Sort Method: quicksort  Memory: 25kB
                                                        Buffers: shared hit=2404
                                                        ->  Nested Loop (actual time=0.006..0.017 rows=5.00 loops=100)
                                                              Buffers: shared hit=2404
                                                              ->  Index Scan using user_posts_user_id_unread_idx on user_posts user_posts_1 (actual time=0.003..0.003 rows=5.00 loops=100)
                                                                    Index Cond: ((user_id = 'bench-reader'::text) AND (rss_link = subscriptions.rss_link))
                                                                    Index Searches: 100
                                                                    Buffers: shared hit=404
                                                              ->  Index Scan using posts_id_rss_link_unique on posts posts_1 (actual time=0.003..0.003 rows=1.00 loops=500)
                                                                    Index Cond: (id = user_posts_1.post_id)
                                                                    Index Searches: 500
                                                                    Buffers: shared hit=2000
                                ->  Hash (actual time=0.171..0.172 rows=1000.00 loops=1)
                                      Buckets: 1024  Batches: 1  Memory Usage: 70kB
                                      Buffers: shared hit=11
                                      ->  Seq Scan on sources sources_1 (actual time=0.004..0.088 rows=1000.00 loops=1)
                                            Buffers: shared hit=11
              ->  Index Scan using posts_id_rss_link_unique on posts (actual time=0.003..0.003 rows=1.00 loops=51)
                    Index Cond: (id = posts_1.id)
                    Index Searches: 51
                    Buffers: shared hit=204
        ->  Index Scan using sources_pkey on sources (actual time=0.003..0.003 rows=1.00 loops=51)
              Index Cond: (rss_link = posts.rss_link)
              Index Searches: 51
              Buffers: shared hit=153
  ->  Index Scan using user_posts_pkey on user_posts (actual time=0.004..0.004 rows=1.00 loops=51)
        Index Cond: ((user_id = 'bench-reader'::text) AND (post_id = posts.id))
        Index Searches: 51
        Buffers: shared hit=204
Planning:
  Buffers: shared hit=77
Planning Time: 1.024 ms
Execution Time: 3.082 ms
```

### A Topic (100 Subscriptions): Deep page (page 10)

```
Nested Loop Left Join (actual time=2.248..2.707 rows=50.00 loops=1)
  Buffers: shared hit=2981
  ->  Nested Loop (actual time=2.238..2.511 rows=50.00 loops=1)
        Buffers: shared hit=2781
        ->  Nested Loop (actual time=2.232..2.371 rows=50.00 loops=1)
              Buffers: shared hit=2631
              ->  Limit (actual time=2.226..2.231 rows=50.00 loops=1)
                    Buffers: shared hit=2431
                    ->  Sort (actual time=2.226..2.228 rows=50.00 loops=1)
                          Sort Key: (COALESCE(posts_1.pub_date, '-infinity'::timestamp with time zone)) DESC, posts_1.id DESC
                          Sort Method: quicksort  Memory: 28kB
                          Buffers: shared hit=2431
                          ->  Hash Join (actual time=0.388..2.219 rows=50.00 loops=1)
                                Hash Cond: (subscriptions.rss_link = sources_1.rss_link)
                                Buffers: shared hit=2431
                                ->  Nested Loop (actual time=0.209..2.031 rows=50.00 loops=1)
                                      Buffers: shared hit=2420
                                      ->  Index Scan using subscriptions_pkey on subscriptions (actual time=0.177..0.239 rows=100.00 loops=1)
                                            Index Cond: ((user_id = 'bench-reader'::text) AND (rss_link = ANY ('{https://bench.example/s1.xml,https://bench.example/s2.xml,https://bench.example/s3.xml,https://bench.example/s4.xml,https://bench.example/s5.xml,https://bench.example/s6.xml,https://bench.example/s7.xml,https://bench.example/s8.xml,https://bench.example/s9.xml,https://bench.example/s10.xml,https://bench.example/s11.xml,https://bench.example/s12.xml,https://bench.example/s13.xml,https://bench.example/s14.xml,https://bench.example/s15.xml,https://bench.example/s16.xml,https://bench.example/s17.xml,https://bench.example/s18.xml,https://bench.example/s19.xml,https://bench.example/s20.xml,https://bench.example/s21.xml,https://bench.example/s22.xml,https://bench.example/s23.xml,https://bench.example/s24.xml,https://bench.example/s25.xml,https://bench.example/s26.xml,https://bench.example/s27.xml,https://bench.example/s28.xml,https://bench.example/s29.xml,https://bench.example/s30.xml,https://bench.example/s31.xml,https://bench.example/s32.xml,https://bench.example/s33.xml,https://bench.example/s34.xml,https://bench.example/s35.xml,https://bench.example/s36.xml,https://bench.example/s37.xml,https://bench.example/s38.xml,https://bench.example/s39.xml,https://bench.example/s40.xml,https://bench.example/s41.xml,https://bench.example/s42.xml,https://bench.example/s43.xml,https://bench.example/s44.xml,https://bench.example/s45.xml,https://bench.example/s46.xml,https://bench.example/s47.xml,https://bench.example/s48.xml,https://bench.example/s49.xml,https://bench.example/s50.xml,https://bench.example/s51.xml,https://bench.example/s52.xml,https://bench.example/s53.xml,https://bench.example/s54.xml,https://bench.example/s55.xml,https://bench.example/s56.xml,https://bench.example/s57.xml,https://bench.example/s58.xml,https://bench.example/s59.xml,https://bench.example/s60.xml,https://bench.example/s61.xml,https://bench.example/s62.xml,https://bench.example/s63.xml,https://bench.example/s64.xml,https://bench.example/s65.xml,https://bench.example/s66.xml,https://bench.example/s67.xml,https://bench.example/s68.xml,https://bench.example/s69.xml,https://bench.example/s70.xml,https://bench.example/s71.xml,https://bench.example/s72.xml,https://bench.example/s73.xml,https://bench.example/s74.xml,https://bench.example/s75.xml,https://bench.example/s76.xml,https://bench.example/s77.xml,https://bench.example/s78.xml,https://bench.example/s79.xml,https://bench.example/s80.xml,https://bench.example/s81.xml,https://bench.example/s82.xml,https://bench.example/s83.xml,https://bench.example/s84.xml,https://bench.example/s85.xml,https://bench.example/s86.xml,https://bench.example/s87.xml,https://bench.example/s88.xml,https://bench.example/s89.xml,https://bench.example/s90.xml,https://bench.example/s91.xml,https://bench.example/s92.xml,https://bench.example/s93.xml,https://bench.example/s94.xml,https://bench.example/s95.xml,https://bench.example/s96.xml,https://bench.example/s97.xml,https://bench.example/s98.xml,https://bench.example/s99.xml,https://bench.example/s100.xml}'::text[])))
                                            Filter: (removed_at IS NULL)
                                            Index Searches: 2
                                            Buffers: shared hit=16
                                      ->  Memoize (actual time=0.018..0.018 rows=0.50 loops=100)
                                            Cache Key: subscriptions.rss_link
                                            Cache Mode: binary
                                            Hits: 0  Misses: 100  Evictions: 0  Overflows: 0  Memory Usage: 12kB
                                            Buffers: shared hit=2404
                                            ->  Limit (actual time=0.017..0.017 rows=0.50 loops=100)
                                                  Buffers: shared hit=2404
                                                  ->  Sort (actual time=0.017..0.017 rows=0.50 loops=100)
                                                        Sort Key: (COALESCE(posts_1.pub_date, '-infinity'::timestamp with time zone)) DESC, posts_1.id DESC
                                                        Sort Method: quicksort  Memory: 25kB
                                                        Buffers: shared hit=2404
                                                        ->  Nested Loop (actual time=0.017..0.017 rows=0.50 loops=100)
                                                              Buffers: shared hit=2404
                                                              ->  Index Scan using user_posts_user_id_unread_idx on user_posts user_posts_1 (actual time=0.003..0.003 rows=5.00 loops=100)
                                                                    Index Cond: ((user_id = 'bench-reader'::text) AND (rss_link = subscriptions.rss_link))
                                                                    Index Searches: 100
                                                                    Buffers: shared hit=404
                                                              ->  Index Scan using posts_id_rss_link_unique on posts posts_1 (actual time=0.003..0.003 rows=0.10 loops=500)
                                                                    Index Cond: (id = user_posts_1.post_id)
                                                                    Filter: (ROW(COALESCE(pub_date, '-infinity'::timestamp with time zone), id) < ROW('2026-12-07 03:24:45.448+00'::timestamp with time zone, 'bench-s50-p5'::text))
                                                                    Rows Removed by Filter: 1
                                                                    Index Searches: 500
                                                                    Buffers: shared hit=2000
                                ->  Hash (actual time=0.174..0.174 rows=1000.00 loops=1)
                                      Buckets: 1024  Batches: 1  Memory Usage: 70kB
                                      Buffers: shared hit=11
                                      ->  Seq Scan on sources sources_1 (actual time=0.004..0.048 rows=1000.00 loops=1)
                                            Buffers: shared hit=11
              ->  Index Scan using posts_id_rss_link_unique on posts (actual time=0.003..0.003 rows=1.00 loops=50)
                    Index Cond: (id = posts_1.id)
                    Index Searches: 50
                    Buffers: shared hit=200
        ->  Index Scan using sources_pkey on sources (actual time=0.003..0.003 rows=1.00 loops=50)
              Index Cond: (rss_link = posts.rss_link)
              Index Searches: 50
              Buffers: shared hit=150
  ->  Index Scan using user_posts_pkey on user_posts (actual time=0.002..0.002 rows=1.00 loops=50)
        Index Cond: ((user_id = 'bench-reader'::text) AND (post_id = posts.id))
        Index Searches: 50
        Buffers: shared hit=200
Planning:
  Buffers: shared hit=77
Planning Time: 1.034 ms
Execution Time: 2.760 ms
```

### A Topic (100 Subscriptions): count

```
Aggregate (actual time=3.261..3.262 rows=1.00 loops=1)
  Buffers: shared hit=3531
  ->  Nested Loop (actual time=0.336..3.230 rows=500.00 loops=1)
        Buffers: shared hit=3531
        ->  Nested Loop (actual time=0.331..1.941 rows=500.00 loops=1)
              Buffers: shared hit=2031
              ->  Hash Join (actual time=0.323..0.422 rows=500.00 loops=1)
                    Hash Cond: (user_posts.rss_link = subscriptions.rss_link)
                    Buffers: shared hit=31
                    ->  Bitmap Heap Scan on user_posts (actual time=0.236..0.263 rows=500.00 loops=1)
                          Recheck Cond: ((user_id = 'bench-reader'::text) AND (rss_link = ANY ('{https://bench.example/s1.xml,https://bench.example/s2.xml,https://bench.example/s3.xml,https://bench.example/s4.xml,https://bench.example/s5.xml,https://bench.example/s6.xml,https://bench.example/s7.xml,https://bench.example/s8.xml,https://bench.example/s9.xml,https://bench.example/s10.xml,https://bench.example/s11.xml,https://bench.example/s12.xml,https://bench.example/s13.xml,https://bench.example/s14.xml,https://bench.example/s15.xml,https://bench.example/s16.xml,https://bench.example/s17.xml,https://bench.example/s18.xml,https://bench.example/s19.xml,https://bench.example/s20.xml,https://bench.example/s21.xml,https://bench.example/s22.xml,https://bench.example/s23.xml,https://bench.example/s24.xml,https://bench.example/s25.xml,https://bench.example/s26.xml,https://bench.example/s27.xml,https://bench.example/s28.xml,https://bench.example/s29.xml,https://bench.example/s30.xml,https://bench.example/s31.xml,https://bench.example/s32.xml,https://bench.example/s33.xml,https://bench.example/s34.xml,https://bench.example/s35.xml,https://bench.example/s36.xml,https://bench.example/s37.xml,https://bench.example/s38.xml,https://bench.example/s39.xml,https://bench.example/s40.xml,https://bench.example/s41.xml,https://bench.example/s42.xml,https://bench.example/s43.xml,https://bench.example/s44.xml,https://bench.example/s45.xml,https://bench.example/s46.xml,https://bench.example/s47.xml,https://bench.example/s48.xml,https://bench.example/s49.xml,https://bench.example/s50.xml,https://bench.example/s51.xml,https://bench.example/s52.xml,https://bench.example/s53.xml,https://bench.example/s54.xml,https://bench.example/s55.xml,https://bench.example/s56.xml,https://bench.example/s57.xml,https://bench.example/s58.xml,https://bench.example/s59.xml,https://bench.example/s60.xml,https://bench.example/s61.xml,https://bench.example/s62.xml,https://bench.example/s63.xml,https://bench.example/s64.xml,https://bench.example/s65.xml,https://bench.example/s66.xml,https://bench.example/s67.xml,https://bench.example/s68.xml,https://bench.example/s69.xml,https://bench.example/s70.xml,https://bench.example/s71.xml,https://bench.example/s72.xml,https://bench.example/s73.xml,https://bench.example/s74.xml,https://bench.example/s75.xml,https://bench.example/s76.xml,https://bench.example/s77.xml,https://bench.example/s78.xml,https://bench.example/s79.xml,https://bench.example/s80.xml,https://bench.example/s81.xml,https://bench.example/s82.xml,https://bench.example/s83.xml,https://bench.example/s84.xml,https://bench.example/s85.xml,https://bench.example/s86.xml,https://bench.example/s87.xml,https://bench.example/s88.xml,https://bench.example/s89.xml,https://bench.example/s90.xml,https://bench.example/s91.xml,https://bench.example/s92.xml,https://bench.example/s93.xml,https://bench.example/s94.xml,https://bench.example/s95.xml,https://bench.example/s96.xml,https://bench.example/s97.xml,https://bench.example/s98.xml,https://bench.example/s99.xml,https://bench.example/s100.xml}'::text[])) AND (read_state = 'unread'::text))
                          Heap Blocks: exact=10
                          Buffers: shared hit=23
                          ->  Bitmap Index Scan on user_posts_user_id_unread_idx (actual time=0.231..0.231 rows=500.00 loops=1)
                                Index Cond: ((user_id = 'bench-reader'::text) AND (rss_link = ANY ('{https://bench.example/s1.xml,https://bench.example/s2.xml,https://bench.example/s3.xml,https://bench.example/s4.xml,https://bench.example/s5.xml,https://bench.example/s6.xml,https://bench.example/s7.xml,https://bench.example/s8.xml,https://bench.example/s9.xml,https://bench.example/s10.xml,https://bench.example/s11.xml,https://bench.example/s12.xml,https://bench.example/s13.xml,https://bench.example/s14.xml,https://bench.example/s15.xml,https://bench.example/s16.xml,https://bench.example/s17.xml,https://bench.example/s18.xml,https://bench.example/s19.xml,https://bench.example/s20.xml,https://bench.example/s21.xml,https://bench.example/s22.xml,https://bench.example/s23.xml,https://bench.example/s24.xml,https://bench.example/s25.xml,https://bench.example/s26.xml,https://bench.example/s27.xml,https://bench.example/s28.xml,https://bench.example/s29.xml,https://bench.example/s30.xml,https://bench.example/s31.xml,https://bench.example/s32.xml,https://bench.example/s33.xml,https://bench.example/s34.xml,https://bench.example/s35.xml,https://bench.example/s36.xml,https://bench.example/s37.xml,https://bench.example/s38.xml,https://bench.example/s39.xml,https://bench.example/s40.xml,https://bench.example/s41.xml,https://bench.example/s42.xml,https://bench.example/s43.xml,https://bench.example/s44.xml,https://bench.example/s45.xml,https://bench.example/s46.xml,https://bench.example/s47.xml,https://bench.example/s48.xml,https://bench.example/s49.xml,https://bench.example/s50.xml,https://bench.example/s51.xml,https://bench.example/s52.xml,https://bench.example/s53.xml,https://bench.example/s54.xml,https://bench.example/s55.xml,https://bench.example/s56.xml,https://bench.example/s57.xml,https://bench.example/s58.xml,https://bench.example/s59.xml,https://bench.example/s60.xml,https://bench.example/s61.xml,https://bench.example/s62.xml,https://bench.example/s63.xml,https://bench.example/s64.xml,https://bench.example/s65.xml,https://bench.example/s66.xml,https://bench.example/s67.xml,https://bench.example/s68.xml,https://bench.example/s69.xml,https://bench.example/s70.xml,https://bench.example/s71.xml,https://bench.example/s72.xml,https://bench.example/s73.xml,https://bench.example/s74.xml,https://bench.example/s75.xml,https://bench.example/s76.xml,https://bench.example/s77.xml,https://bench.example/s78.xml,https://bench.example/s79.xml,https://bench.example/s80.xml,https://bench.example/s81.xml,https://bench.example/s82.xml,https://bench.example/s83.xml,https://bench.example/s84.xml,https://bench.example/s85.xml,https://bench.example/s86.xml,https://bench.example/s87.xml,https://bench.example/s88.xml,https://bench.example/s89.xml,https://bench.example/s90.xml,https://bench.example/s91.xml,https://bench.example/s92.xml,https://bench.example/s93.xml,https://bench.example/s94.xml,https://bench.example/s95.xml,https://bench.example/s96.xml,https://bench.example/s97.xml,https://bench.example/s98.xml,https://bench.example/s99.xml,https://bench.example/s100.xml}'::text[])))
                                Index Searches: 3
                                Buffers: shared hit=13
                    ->  Hash (actual time=0.082..0.082 rows=300.00 loops=1)
                          Buckets: 1024  Batches: 1  Memory Usage: 31kB
                          Buffers: shared hit=8
                          ->  Bitmap Heap Scan on subscriptions (actual time=0.017..0.048 rows=300.00 loops=1)
                                Recheck Cond: (user_id = 'bench-reader'::text)
                                Filter: (removed_at IS NULL)
                                Heap Blocks: exact=4
                                Buffers: shared hit=8
                                ->  Bitmap Index Scan on subscriptions_user_id_topic_id_idx (actual time=0.011..0.011 rows=300.00 loops=1)
                                      Index Cond: (user_id = 'bench-reader'::text)
                                      Index Searches: 1
                                      Buffers: shared hit=4
              ->  Index Scan using posts_pkey on posts (actual time=0.003..0.003 rows=1.00 loops=500)
                    Index Cond: (id = user_posts.post_id)
                    Index Searches: 500
                    Buffers: shared hit=2000
        ->  Index Only Scan using sources_pkey on sources (actual time=0.002..0.002 rows=1.00 loops=500)
              Index Cond: (rss_link = posts.rss_link)
              Heap Fetches: 500
              Index Searches: 500
              Buffers: shared hit=1500
Planning:
  Buffers: shared hit=31
Planning Time: 0.844 ms
Execution Time: 3.290 ms
```

## Favorites

402 Posts in the list. Times are the median and 95th percentile of 15 runs of the repository call, including the round trip.

- Count (first page only): 2.9 ms median, 2.9 ms p95
- First page: 50 rows, 6.0 ms median, 6.3 ms p95
- Deep page (page 9): 2 rows, 2.5 ms median, 2.8 ms p95

### Favorites: First page

```
Limit (actual time=4.456..4.461 rows=51.00 loops=1)
  Buffers: shared hit=4458
  ->  Sort (actual time=4.456..4.458 rows=51.00 loops=1)
        Sort Key: (COALESCE(posts.pub_date, '-infinity'::timestamp with time zone)) DESC, user_posts.post_id DESC
        Sort Method: top-N heapsort  Memory: 68kB
        Buffers: shared hit=4458
        ->  Nested Loop Left Join (actual time=0.047..4.301 rows=402.00 loops=1)
              Buffers: shared hit=4458
              ->  Nested Loop (actual time=0.035..2.408 rows=402.00 loops=1)
                    Buffers: shared hit=2850
                    ->  Nested Loop (actual time=0.029..1.323 rows=402.00 loops=1)
                          Buffers: shared hit=1644
                          ->  Bitmap Heap Scan on user_posts (actual time=0.020..0.055 rows=402.00 loops=1)
                                Recheck Cond: ((user_id = 'bench-reader'::text) AND (favorite_at IS NOT NULL))
                                Heap Blocks: exact=30
                                Buffers: shared hit=36
                                ->  Bitmap Index Scan on user_posts_user_id_favorite_at_idx (actual time=0.015..0.015 rows=402.00 loops=1)
                                      Index Cond: (user_id = 'bench-reader'::text)
                                      Index Searches: 1
                                      Buffers: shared hit=6
                          ->  Index Scan using posts_pkey on posts (actual time=0.003..0.003 rows=1.00 loops=402)
                                Index Cond: (id = user_posts.post_id)
                                Index Searches: 402
                                Buffers: shared hit=1608
                    ->  Index Scan using sources_pkey on sources (actual time=0.002..0.002 rows=1.00 loops=402)
                          Index Cond: (rss_link = posts.rss_link)
                          Index Searches: 402
                          Buffers: shared hit=1206
              ->  Index Scan using subscriptions_pkey on subscriptions (actual time=0.003..0.003 rows=1.00 loops=402)
                    Index Cond: ((user_id = 'bench-reader'::text) AND (rss_link = user_posts.rss_link))
                    Filter: (removed_at IS NULL)
                    Index Searches: 402
                    Buffers: shared hit=1608
Planning:
  Buffers: shared hit=39
Planning Time: 0.738 ms
Execution Time: 4.507 ms
```

### Favorites: Deep page (page 9)

```
Limit (actual time=1.333..1.334 rows=2.00 loops=1)
  Buffers: shared hit=1658
  ->  Sort (actual time=1.332..1.333 rows=2.00 loops=1)
        Sort Key: (COALESCE(posts.pub_date, '-infinity'::timestamp with time zone)) DESC, user_posts.post_id DESC
        Sort Method: quicksort  Memory: 26kB
        Buffers: shared hit=1658
        ->  Nested Loop Left Join (actual time=0.502..1.329 rows=2.00 loops=1)
              Buffers: shared hit=1658
              ->  Nested Loop (actual time=0.490..1.310 rows=2.00 loops=1)
                    Buffers: shared hit=1650
                    ->  Nested Loop (actual time=0.483..1.300 rows=2.00 loops=1)
                          Buffers: shared hit=1644
                          ->  Bitmap Heap Scan on user_posts (actual time=0.018..0.047 rows=402.00 loops=1)
                                Recheck Cond: ((user_id = 'bench-reader'::text) AND (favorite_at IS NOT NULL))
                                Heap Blocks: exact=30
                                Buffers: shared hit=36
                                ->  Bitmap Index Scan on user_posts_user_id_favorite_at_idx (actual time=0.013..0.013 rows=402.00 loops=1)
                                      Index Cond: (user_id = 'bench-reader'::text)
                                      Index Searches: 1
                                      Buffers: shared hit=6
                          ->  Index Scan using posts_pkey on posts (actual time=0.003..0.003 rows=0.00 loops=402)
                                Index Cond: (id = user_posts.post_id)
                                Filter: (ROW(COALESCE(pub_date, '-infinity'::timestamp with time zone), id) < ROW('-infinity'::timestamp with time zone, 'bench-s260-p50'::text))
                                Rows Removed by Filter: 1
                                Index Searches: 402
                                Buffers: shared hit=1608
                    ->  Index Scan using sources_pkey on sources (actual time=0.004..0.004 rows=1.00 loops=2)
                          Index Cond: (rss_link = posts.rss_link)
                          Index Searches: 2
                          Buffers: shared hit=6
              ->  Index Scan using subscriptions_pkey on subscriptions (actual time=0.006..0.006 rows=1.00 loops=2)
                    Index Cond: ((user_id = 'bench-reader'::text) AND (rss_link = user_posts.rss_link))
                    Filter: (removed_at IS NULL)
                    Index Searches: 2
                    Buffers: shared hit=8
Planning:
  Buffers: shared hit=39
Planning Time: 0.768 ms
Execution Time: 1.375 ms
```

### Favorites: count

```
Aggregate (actual time=2.552..2.553 rows=1.00 loops=1)
  Buffers: shared hit=2850
  ->  Nested Loop (actual time=0.038..2.526 rows=402.00 loops=1)
        Buffers: shared hit=2850
        ->  Nested Loop (actual time=0.028..1.439 rows=402.00 loops=1)
              Buffers: shared hit=1644
              ->  Bitmap Heap Scan on user_posts (actual time=0.020..0.051 rows=402.00 loops=1)
                    Recheck Cond: ((user_id = 'bench-reader'::text) AND (favorite_at IS NOT NULL))
                    Heap Blocks: exact=30
                    Buffers: shared hit=36
                    ->  Bitmap Index Scan on user_posts_user_id_favorite_at_idx (actual time=0.014..0.014 rows=402.00 loops=1)
                          Index Cond: (user_id = 'bench-reader'::text)
                          Index Searches: 1
                          Buffers: shared hit=6
              ->  Memoize (actual time=0.003..0.003 rows=1.00 loops=402)
                    Cache Key: user_posts.post_id
                    Cache Mode: logical
                    Hits: 0  Misses: 402  Evictions: 0  Overflows: 0  Memory Usage: 62kB
                    Buffers: shared hit=1608
                    ->  Index Scan using posts_pkey on posts (actual time=0.003..0.003 rows=1.00 loops=402)
                          Index Cond: (id = user_posts.post_id)
                          Index Searches: 402
                          Buffers: shared hit=1608
        ->  Index Only Scan using sources_pkey on sources (actual time=0.003..0.003 rows=1.00 loops=402)
              Index Cond: (rss_link = posts.rss_link)
              Heap Fetches: 402
              Index Searches: 402
              Buffers: shared hit=1206
Planning:
  Buffers: shared hit=23
Planning Time: 0.436 ms
Execution Time: 2.568 ms
```
