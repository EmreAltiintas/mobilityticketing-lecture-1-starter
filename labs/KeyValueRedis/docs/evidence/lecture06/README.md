# Lecture 6: Redis cache on top of MongoDB journey search

All runs were made on 2026-12-02 (UTC) against `redis:7-alpine` (persistence off: `save ""`, `appendonly no`) and `mongo:8.0`, using the lecture 5 fixture (`LAB05:A` to `LAB05:F`). Raw output is in [logs/](logs/). Times are UTC.

Keys used below, shortened:

| Name | Key |
|---|---|
| `KM` | `search:LAB06:v2:city:CPH:origin:STOP-NORREPORT:destination:STOP-AIRPORT:start:2026-10-02T06:00:00.0000000Z:end:2026-10-02T07:00:00.0000000Z` |
| `KE` | same, with `start:2026-10-02T18:00:00.0000000Z:end:2026-10-02T19:00:00.0000000Z` |

`elapsed` is measured inside the process and includes the first Redis connection of that process.

## Reproduce

Setup:

```sh
docker compose up -d mongo redis
docker compose exec -T mongo mongosh --quiet --file /scripts/lecture05/reset.js
docker compose exec -T redis redis-cli PING
dotnet run --project database/redis/lecture06/CacheLab
```

Expected: `PONG`, then `trips=[LAB05-T-OK] mongoCalls=1`. Other commands: `dotnet run --project database/redis/lecture06/CacheLab -- cached morning 20` (also `uncached`, `legacy`, `key`, `concurrent`, `probe`). Tests: `dotnet test database/redis/lecture06/CacheLab.Tests`.

Reset (single keys only, no FLUSHALL):

```sh
docker compose exec -T mongo mongosh --quiet --file /scripts/lecture05/reset.js
docker compose exec -T redis redis-cli DEL "<KM>" "<KE>" search:LAB06:CPH:STOP-NORREPORT:STOP-AIRPORT stop:LAB06:STOP-NORREPORT route:LAB06:LINE-M2 availability:LAB06:TRIP-ONE availability:LAB06:TRIP-TWO availability:LAB06:TRIP-LUA
docker compose start mongo redis   # after the outage tests
```

On Git Bash for Windows, prefix the `docker compose exec` commands with `MSYS_NO_PATHCONV=1`, otherwise `/scripts/...` is rewritten to a Windows path (this happened once in [logs/clean_setup.txt](logs/clean_setup.txt), line 9).

Clean-state check ([logs/clean_setup.txt](logs/clean_setup.txt)): `docker compose down`, `up -d mongo redis`, reset, `PONG`, uncached run gives `trips=[LAB05-T-OK] mongoCalls=1`, no `*LAB06*` keys left. `dotnet build`: 0 warnings, 0 errors. `dotnet test`: 22 passed, 0 failed.

Code: [CacheKey.cs](../../../database/redis/lecture06/CacheLab/CacheKey.cs), [CachedJourneySearch.cs](../../../database/redis/lecture06/CacheLab/CachedJourneySearch.cs), [Program.cs](../../../database/redis/lecture06/CacheLab/Program.cs), [decrement_if_positive.lua](../../../database/redis/lecture06/decrement_if_positive.lua), [tests](../../../database/redis/lecture06/CacheLab.Tests/CacheTests.cs).

## 1. Redis basics and the uncached search

Log: [logs/s1_s2.txt](logs/s1_s2.txt).

`SET stop:LAB06:STOP-NORREPORT "Norreport Station" EX 20`:

| Step | Command | Output |
|---|---|---|
| before expiry | `GET` | `Norreport Station` |
| before expiry | `TTL` | `20` |
| after 21 s | `GET` | `(nil)` (empty line in redis-cli) |
| after 21 s | `TTL` | `-2` |

Uncached morning search (CPH, STOP-NORREPORT, STOP-AIRPORT, 2026-10-02 06:00 to 07:00): `trips=[LAB05-T-OK] mongoCalls=1 elapsed=59 ms`.

## 2. Key function, and the incomplete key

My key contains `search`, `LAB06`, `v2`, city, origin, destination, start and end. IDs go through `Uri.EscapeDataString`, times through UTC `"O"` with the invariant culture. Empty IDs and `end <= start` throw before Redis is touched. These cases are unit tests (all pass): morning vs evening differ, reverse direction differs, `06:00Z` equals `08:00+02:00`, `A:B`/`C` differs from `A`/`B:C`, IDs are case-sensitive.

Incomplete key `search:LAB06:CPH:STOP-NORREPORT:STOP-AIRPORT`, 300 s expiry:

| Step | Source | Trips | MongoDB calls | elapsed |
|---|---|---|---|---|
| morning, miss, stored | MongoDB | `[LAB05-T-OK]` | 1 | 122 ms |
| `TTL` | | `300` | | |
| evening through the same key | Redis | `[LAB05-T-OK]` | 0 | 84 ms |
| evening uncached | MongoDB | `[]` | 1 | 55 ms |

Why: the key does not contain start and end, so 06:00-07:00 and 18:00-19:00 map to the same entry. The evening request found the morning value and never reached MongoDB. Same direction, same stops, different window: the window is part of the question and must be part of the key. After `DEL` of that exact key, the evening search gave `[]` from MongoDB.

## 3. Cache-aside implementation

Behaviour checked by the runs below and by the tests: Redis is read first; a hit prints `hit` and makes no MongoDB call; a miss prints `miss`, calls MongoDB and stores `{"schemaVersion":2,"cachedAtUtc":...,"items":[...]}` with value and expiry in one `SET ... EX`. An empty `items` array is valid and cached. Invalid cached values print `invalid` and are overwritten. One shared `ConnectionMultiplexer` with `AbortOnConnectFail=false`, `ConnectTimeout=500`, `AsyncTimeout=500`, `ConnectRetry=1`, and `BacklogPolicy.FailFast` (added after section 6, see there).

## 4. Tests A to D

Log: [logs/s4_s5.txt](logs/s4_s5.txt).

| Test | Step | Source | Trips | MongoDB calls | elapsed |
|---|---|---|---|---|---|
| A | first search (`miss`) | MongoDB | `[LAB05-T-OK]` | 1 | 118 ms |
| A | `TTL KM` | | `20` | | |
| A | second search (`hit`) | Redis | `[LAB05-T-OK]` | 0 | 88 ms |
| B | evening, first (`miss`) | MongoDB | `[]` | 1 | 110 ms |
| B | `GET KE` | | `{"schemaVersion":2,"cachedAtUtc":"2026-12-02T09:47:25.2047118+00:00","items":[]}` | | |
| B | evening, second (`hit`) | Redis | `[]` | 0 | 91 ms |
| C | `EXPIRE KM 1`, wait 2 s, `TTL KM` | | `-2` | | |
| C | search again (`miss`) | MongoDB | `[LAB05-T-OK]` | 1 | 115 ms |
| D | `SET KM not-json EX 60` then search (`invalid`) | MongoDB | `[LAB05-T-OK]` | 1 | 119 ms |
| D | `TTL KM` after overwrite | | `20` | | |
| D | `schemaVersion` 1 (`invalid`) | MongoDB | `[LAB05-T-OK]` | 1 | 121 ms |
| D | `items` missing (`invalid`) | MongoDB | `[LAB05-T-OK]` | 1 | 116 ms |
| D | item with only `tripId` (`invalid`) | MongoDB | `[LAB05-T-OK]` | 1 | 119 ms |

The cached empty list shows that `[]` from Redis is a real answer, not a miss. The `TTL` of `20` after the `invalid` overwrite shows the bad value was replaced with a fresh entry and the 60 s from my `SET` was not kept.

## 5. Cancelling a cached departure

Log: [logs/s4_s5.txt](logs/s4_s5.txt), section `S5 cancel`. Cancel was `updateMany` on `LAB05:` documents setting `status` to `Cancelled` where `tripId` is `LAB05-T-OK` (`matchedCount: 6, modifiedCount: 2`, because `LAB05:A` and `LAB05:C` both hold the trip).

| Step | Source | Trips | MongoDB calls | elapsed |
|---|---|---|---|---|
| cached search, 300 s expiry (`miss`) | MongoDB | `[LAB05-T-OK]` | 1 | 115 ms |
| (cancel in MongoDB) | | | | |
| uncached search | MongoDB | `[]` | 1 | 55 ms |
| cached search before expiry (`hit`) | Redis | `[LAB05-T-OK]` | 0 | 85 ms |
| `DEL KM` (exact key), then cached search (`miss`) | MongoDB | `[]` | 1 | 117 ms |

Then I restored the 20 s expiry and reset MongoDB: cached morning search gave `[LAB05-T-OK]`, `TTL 20`, and I deleted `KM`.

What the passenger sees: before the delete, a passenger who searches gets `LAB05-T-OK` from Redis even though MongoDB says it is cancelled. After the delete, the next search goes to MongoDB and gets `[]`.

If MongoDB has not received the cancel yet, a delete does not help. I tested that order (section `S5b` in the log): reset, `DEL KM`, cached search (stores `LAB05-T-OK` again), `DEL KM`, cached search (stores `LAB05-T-OK` again, 112 ms), then cancel. The next cached search was a `hit` with `[LAB05-T-OK]`. So the delete must come after the MongoDB write.

A search already running when the delete happens (quiz question 6) can write an old result back. This I did not reproduce, it is my reasoning: the search reads MongoDB before the cancel, the cancel and the `DEL` happen, then the search finishes and runs `SET`, which stores the pre-cancel result with a fresh expiry. A short expiry limits how long that wrong entry lives.

## 6. Redis stopped

Logs: [logs/s6_s7_first_run.txt](logs/s6_s7_first_run.txt) (first run), [logs/s6_rerun_failfast.txt](logs/s6_rerun_failfast.txt) (after the fix).

| Test | Services stopped | Output | Source | Trips | MongoDB calls | elapsed |
|---|---|---|---|---|---|---|
| first run, search 1 | redis | `cache unavailable (read): RedisConnectionException` | MongoDB | `[LAB05-T-OK]` | 1 | 6569 ms |
| first run, search 2 | redis | same | MongoDB | `[LAB05-T-OK]` | 1 | 5567 ms |
| first run | redis, mongo | `cache unavailable (read)` then `SEARCH FAILED ... TimeoutException` | none | none (no `[]`) | | 7561 ms |
| after fix, search 1 | redis | `cache unavailable (read)` | MongoDB | `[LAB05-T-OK]` | 1 | 572 ms |
| after fix, search 2 | redis | same | MongoDB | `[LAB05-T-OK]` | 1 | 573 ms |
| after fix | redis, mongo | `cache unavailable (read)` then `SEARCH FAILED ... TimeoutException` | none | none (no `[]`) | | 2561 ms |
| after `docker compose start mongo redis` | none | `PONG`, `miss`, search | MongoDB | `[LAB05-T-OK]` | 1 | 124 ms |

The first run was slow although `AsyncTimeout` is 500 ms. The `probe` command showed connect 527 ms and then `GET failed 4999 ms` with "The message timed out in the backlog attempting to send because no connection became available (5000ms)" (console output, not saved in a log file). StackExchange.Redis queues commands while disconnected. I set `BacklogPolicy = BacklogPolicy.FailFast`; the probe's `GET` then failed in 5 ms. About 527 ms of the 572 ms is the connect attempt at process start, which a long-running service pays once, not per search.

When both are down, the failure is visible (`SEARCH FAILED`, exit code 2) and the code never returns `[]` for it. After the restart the first search was a `miss` because the cache was empty (persistence is off).

## 7. Ten concurrent identical searches

Log: [logs/s6_s7_first_run.txt](logs/s6_s7_first_run.txt), section `S7`. `KM` deleted first. A 200 ms delay before the MongoDB query is a command-line argument of `concurrent`, not a code change, so nothing needs removing afterwards.

| Batch | Delay | Outcomes | MongoDB calls | elapsed |
|---|---|---|---|---|
| 1, `KM` absent | 200 ms | 10 misses stored | 10 | 328 ms |
| 2, same batch before expiry | 200 ms | 10 hits | 0 | 93 ms |
| no delay, `KM` absent | 0 ms | 10 misses stored | 10 | 125 ms |

All ten calls checked Redis before any of them had stored a value, so all ten called MongoDB and each wrote the same result. With the cache warm, the same ten calls gave zero MongoDB calls. This is a cache stampede. I did not try single-flight (optional).

## 8. Seat counter

Log: [logs/s8_s9.txt](logs/s8_s9.txt). Script: `decrement_if_positive.lua` returns the new value, `-1` if the stored value is not positive, `-2` if the key does not exist.

| Step | Output |
|---|---|
| `SET availability:LAB06:TRIP-ONE 0 EX 60`, `GET` | `0` |
| `SET availability:LAB06:TRIP-TWO 10 EX 60`, `GET` | `10` |
| `SET availability:LAB06:TRIP-LUA 1 EX 60`, script with `1` | `0` |
| script again | `-1` |
| `GET`, `TTL` | `0`, `59` |
| `DEL`, script again | `-2` |
| `GET`, `EXISTS` | empty, `0` |
| script on `TRIP-ONE` (0) / `TRIP-TWO` (10) | `-1` / `9` |

A missing key means Redis has no information (`-2`: availability unknown, I must ask the database). A stored `0` is a real answer: sold out. Treating missing as `0` would show a free trip as full. The script runs atomically, so two buyers cannot both take the last seat, and the stored value stays `0` instead of going negative.

Changing the Redis counter is not a purchase. In this lab no PostgreSQL reservation, ticket or payment row is written, so the counter can be lost on expiry or restart without losing any sale.

## 9. What belongs in Redis

Example values for routes and stops come from `database/postgres/init/002_seed.sql`; I did not query PostgreSQL in this run. Expiries for route and stop are the ones I used in the SET test, not a design decision.

| Data | Example key | Example value | Source database | Expiry | Updated by | Deleted when | Fallback if no usable copy |
|---|---|---|---|---|---|---|---|
| search results | `KM` | `{"schemaVersion":2,"cachedAtUtc":...,"items":[{"tripId":"LAB05-T-OK",...}]}` | MongoDB `journey_search` | 20 s | search code on a miss | expiry, or `DEL` after a cancel | MongoDB |
| trip availability | `availability:LAB06:TRIP-TWO` | `10` | PostgreSQL (seed has `trips.capacity`, `reserved_seats`) | 60 s | the Lua script on a seat request | expiry, or when the trip is cancelled | PostgreSQL (`-2` means unknown) |
| route information | `route:LAB06:LINE-M2` | `{"id":"LINE-M2","operatorId":"OP-METRO","cityId":"CPH","mode":"metro","shortName":"M2","stops":[...]}` | PostgreSQL `routes`, `route_stops` | 3600 s | loader on a miss | expiry, or when the route changes | PostgreSQL |
| stop information | `stop:LAB06:STOP-NORREPORT` | `{"id":"STOP-NORREPORT","cityId":"CPH","name":"Norreport"}` | PostgreSQL `stops` | 3600 s | loader on a miss | expiry, or when the stop changes | PostgreSQL |

The "updated by", "deleted when" and "fallback" columns for availability, route and stop are my design reading, not tested code.

SET/GET/DEL on a route and a stop (log section `S9`): `SET ... EX 3600` gave `OK`, `GET` returned the JSON, `TTL` was `3600`, `DEL` returned `1`, and `GET` afterwards was empty, for both `route:LAB06:LINE-M2` and `stop:LAB06:STOP-NORREPORT`. A final `--scan --pattern '*LAB06*'` listed no keys.

Expiry for journey search outside the lab: I would keep 20 s. What can still make a result stale within those 20 s: a cancel (section 5: `LAB05-T-OK` was served from Redis after MongoDB had cancelled it), and `availableSeats`, which is stored inside each cached item and changes without a search being invalidated. Two passengers a minute apart do not share an entry with a 20 s expiry (test C: after expiry the next search was a `miss`); within 20 s they do (test A: second search was a `hit`).

## Freshness and failure choices

**Expiry.** I would use 20 s for journey search. Section 5 shows a cancelled departure was served from Redis until the entry was deleted or expired, and section 4 test C shows the entry is gone after expiry (`TTL -2`) and the next search read MongoDB. With 20 s the worst case I can show is one cancelled trip visible for at most 20 s. I would not use 300 s: in section 5 that is the value that kept `LAB05-T-OK` visible. What can still be stale: `availableSeats` inside cached items (I did not test a change to it) and any trip cancelled in the last 20 s.

**Cancel.** I would do both: delete the exact key after the MongoDB cancel has been written, and keep the short expiry. Section 5 shows the delete works (`[]` right after `DEL KM`) and section 5b shows deleting before the MongoDB write does not (`LAB05-T-OK` was stored again). The remaining risk is a search that was already running when the delete happened and writes the old result back (my reasoning, not reproduced); the expiry bounds it to 20 s. Each cancel would also have to delete every key whose window contains the trip, and I only deleted the one key I knew.

**Redis down.** The search falls back to MongoDB and prints `cache unavailable`. In section 6 the result was still `LAB05-T-OK` after 572 ms instead of an error, so passengers can still search. When MongoDB is also down, the search fails visibly after 2561 ms with `SEARCH FAILED` and never returns `[]`, because an empty list would tell a passenger there are no trips. The cost of the fallback is that all load goes to MongoDB while Redis is down (section 7: ten uncached calls made ten MongoDB calls). I did not measure MongoDB under that load.

## Gaps

- No `docs/dossier.md` exists in this folder, so there is no link from it to this file.
- Single-flight (section 7, optional) not implemented or tested.
- Quiz question 6 (in-flight search writes an old result back) is explained, not reproduced.
- PostgreSQL was not started; route, stop and availability values come from the seed file, not from queries.
