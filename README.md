# MobilityTicketing

Databases for Developers (E2026). This is our Compulsory Assignment #2: the work from W40 to W47 on MobilityTicketing (MongoDB journey search, Redis cache, route overview, departure search, last-seat booking).

Group members: Emre Altintas and Justin Anthony Kapelke Jørgensen

The earlier PostgreSQL work (W35 to W38, Compulsory Assignment #1) is also here. Its README is [docs/ca1-README.md](docs/ca1-README.md).

## Submitted commit

Code and evidence commit: `db01be24b4dcae1db63d9ee373636f824e05ed48`

The next commit changes only this README. The tag `ca2-submission` points to it:

```sh
git rev-parse ca2-submission
```

## Prerequisites

- Docker with Compose (used: 29.10.1). `mongosh`, `psql` and `redis-cli` run inside the containers.
- .NET SDK 8 or later, only for the Redis lab (`net8.0`). Used: SDK 11.0.100-rc.3 with runtime 8.0.33.
- Git Bash users: put `MSYS_NO_PATHCONV=1` before `docker compose exec` commands with a `/scripts/...` path, or the path is rewritten.

Images: `mongo:8.0`, `redis:7-alpine`, `postgres:17-alpine` (root), `postgres:17-bookworm` (route overview, query optimization), `postgres:17` (transactions).

## Setup

Run one topic at a time, each from its own folder. Each lab has its own `compose.yaml`. Stop the previous topic first with `docker compose down`.

The NoSQL and Redis labs both use Mongo on port 27017, so they cannot run together. The Redis lab also has a Postgres on port 5432. Start it with service names (`mongo redis`), not a plain `docker compose up`, because a local PostgreSQL can already use 5432. The other labs use no host ports.

### NoSQL: MongoDB journey search (W40)

From the repository root:

```sh
docker compose up -d --wait mongo
docker compose exec -T mongo mongosh mobility /scripts/lecture05/setup.js
docker compose exec -T mongo mongosh mobility /scripts/lecture05/validation.js
docker compose exec -T mongo mongosh mobility /scripts/lecture05/search.js
docker compose exec -T mongo mongosh mobility /scripts/lecture05/search_bug.js
docker compose exec -T mongo mongosh mobility /scripts/lecture05/updates.js
docker compose exec -T mongo mongosh mobility /scripts/lecture05/growth.js
docker compose exec -T mongo mongosh mobility /scripts/lecture05/alternative.js
```

Check: `search.js` returns `["LAB05-T-OK"]` for the first search and ends with `ALL TESTS PASSED`.

### Key-value: Redis cache (W41)

From `labs/KeyValueRedis`:

```sh
docker compose up -d --wait mongo redis
docker compose exec -T mongo mongosh --quiet --file /scripts/lecture05/reset.js
docker compose exec -T redis redis-cli PING
dotnet run --project database/redis/lecture06/CacheLab
dotnet test database/redis/lecture06/CacheLab.Tests
```

Check: `PONG`, then `trips=[LAB05-T-OK] mongoCalls=1`, then 22 tests passed. This lab has its own MongoDB fixture, not the one in the root.

### Database design optimization: route overview (W43)

From `labs/DatabaseDesignOptimization`:

```sh
docker compose up -d --wait postgres
docker compose build app tests
docker compose run --rm app reset
docker compose run --rm tests --filter Category=Starter
docker compose run --rm tests --filter Category=Acceptance
docker compose run --rm tests --filter Category=Student
```

Check: `reset` prints `Restored lab07: four routes, nine trips, no bookings or snapshots.` The tests pass 9, 38 and 6. These commands add new log and `.trx` files to `docs/evidence/lecture07/`.

### Query optimization: departure search (W44)

From `labs/QueryOptimization`:

```sh
docker compose up -d --wait postgres
docker compose exec -T postgres bash /lab/run.sh reset
docker compose exec -T postgres bash /lab/run.sh check
docker compose exec -T postgres bash /lab/run.sh indexes
```

Check: `check` prints four `PASS` lines, before and after `indexes`. `indexes` lists `trips_route_departure_scheduled_idx` at 4408 kB. When you run `run.sh measure`, write the output outside `docs/`, so the submitted plans are not overwritten.

### Transactions: last seat (W45)

From `labs/Transactions`:

```sh
docker compose up -d --wait postgres
docker compose exec -T postgres bash /lab/run.sh reset
docker compose exec -T postgres bash /lab/run.sh check
docker compose exec -T postgres bash /lab/run.sh inspect
```

Check: `check` ends with `Single-session checks passed.` and `inspect` shows T-LAST with 0 reserved seats and 0 bookings.

The two-session experiments are in [evidence.md](labs/Transactions/docs/evidence.md). To repeat one, open a session per terminal with `docker compose exec postgres psql -X -U mobility -d mobility_l09 -v ON_ERROR_STOP=1 -v VERBOSITY=verbose` and run a file with `\i /lab/sql/variants/<file>.sql`.

## Reset

| Topic | Reset the data |
| --- | --- |
| NoSQL | `docker compose exec -T mongo mongosh mobility /scripts/lecture05/setup.js` |
| Key-value | The MongoDB reset above, then the Redis `DEL` below |
| Route overview | `docker compose run --rm app reset` |
| Query optimization | `docker compose exec -T postgres bash /lab/run.sh reset`, then `run.sh indexes` |
| Transactions | `docker compose exec -T postgres bash /lab/run.sh reset` (end open transactions first) |

Redis: delete the lab keys by name, not with `FLUSHALL`:

```sh
docker compose exec -T redis redis-cli DEL \
  "search:LAB06:v2:city:CPH:origin:STOP-NORREPORT:destination:STOP-AIRPORT:start:2026-10-02T06:00:00.0000000Z:end:2026-10-02T07:00:00.0000000Z" \
  "search:LAB06:v2:city:CPH:origin:STOP-NORREPORT:destination:STOP-AIRPORT:start:2026-10-02T18:00:00.0000000Z:end:2026-10-02T19:00:00.0000000Z" \
  search:LAB06:CPH:STOP-NORREPORT:STOP-AIRPORT stop:LAB06:STOP-NORREPORT route:LAB06:LINE-M2 \
  availability:LAB06:TRIP-ONE availability:LAB06:TRIP-TWO availability:LAB06:TRIP-LUA
```

Reset a whole topic, including its volumes, from the folder where you started it:

```sh
docker compose down -v
```

## Topic overview

| Topic | Code | Tests | Evidence |
| --- | --- | --- | --- |
| NoSQL (W40) | [scripts](database/mongodb/lecture05/), [compose.yaml](compose.yaml) | [validation.js](database/mongodb/lecture05/validation.js) and the checks in each script | [RESULTS.md](database/mongodb/lecture05/RESULTS.md) |
| Key-value (W41) | [CacheLab](labs/KeyValueRedis/database/redis/lecture06/CacheLab/), [decrement_if_positive.lua](labs/KeyValueRedis/database/redis/lecture06/decrement_if_positive.lua) | [CacheTests.cs](labs/KeyValueRedis/database/redis/lecture06/CacheLab.Tests/CacheTests.cs) | [README.md](labs/KeyValueRedis/docs/evidence/lecture06/README.md), [logs](labs/KeyValueRedis/docs/evidence/lecture06/logs/) |
| Database design optimization (W43) | [StudentApplication.cs](labs/DatabaseDesignOptimization/src/MobilityTicketing.Lecture07/StudentApplication.cs), [03-read-model.sql](labs/DatabaseDesignOptimization/database/postgres/lecture07/03-read-model.sql) | [StudentTests.cs](labs/DatabaseDesignOptimization/tests/MobilityTicketing.Lecture07.Tests/StudentTests.cs) (6 tests), [.trx files](labs/DatabaseDesignOptimization/docs/evidence/lecture07/tests/) | [README.md](labs/DatabaseDesignOptimization/docs/evidence/lecture07/README.md), [design.md](labs/DatabaseDesignOptimization/docs/design.md), [demo-output.txt](labs/DatabaseDesignOptimization/docs/evidence/lecture07/demo-output.txt) |
| Query optimization (W44) | [candidate.sql](labs/QueryOptimization/queries/candidate.sql), [indexes.sql](labs/QueryOptimization/queries/indexes.sql) | `run.sh check` (supplied) | [evidence.md](labs/QueryOptimization/docs/evidence.md), [plans](labs/QueryOptimization/docs/) |
| Transactions (W45) | [book.sql](labs/Transactions/sql/book.sql), [variants](labs/Transactions/sql/variants/) | [check.sql](labs/Transactions/sql/check.sql) (supplied), [session outputs](labs/Transactions/docs/output/) | [evidence.md](labs/Transactions/docs/evidence.md) |

## Review guide

### Submitted commit and setup

See [Submitted commit](#submitted-commit), [Setup](#setup) and [Reset](#reset).

### Work and evidence per topic

- NoSQL: [scripts](database/mongodb/lecture05/), [RESULTS.md](database/mongodb/lecture05/RESULTS.md)
- Key-value: [CacheLab](labs/KeyValueRedis/database/redis/lecture06/CacheLab/), [evidence](labs/KeyValueRedis/docs/evidence/lecture06/README.md)
- Database design optimization: [StudentApplication.cs](labs/DatabaseDesignOptimization/src/MobilityTicketing.Lecture07/StudentApplication.cs), [evidence](labs/DatabaseDesignOptimization/docs/evidence/lecture07/README.md). [design.md](labs/DatabaseDesignOptimization/docs/design.md) explains why the board is computed live from the trips instead of kept in a summary table (section "Compute live vs maintain a summary table").
- Query optimization: [candidate.sql](labs/QueryOptimization/queries/candidate.sql), [evidence.md](labs/QueryOptimization/docs/evidence.md)
- Transactions: [book.sql](labs/Transactions/sql/book.sql), [evidence.md](labs/Transactions/docs/evidence.md)

### Decision 1: a partial composite index for departure search

**Chose.** The index `trips_route_departure_scheduled_idx` on `(route_id, scheduled_departure_utc, id) WHERE status = 'Scheduled'`, plus a query that filters the time with a plain range. The baseline casts the column to a date, so no index could be used.

**Alternative.** An index on `route_id` only (832 kB).

**Why it fits MobilityTicketing.** The departure search shows the first 20 scheduled departures of one route on one day, in time order. With the composite index Postgres goes straight to that route and day, reads the rows already sorted and stops after 20. A route-only index cannot do that for the biggest route, R-0 (about 75 % of the trips): the planner did not use it.

**Evidence.** [evidence.md](labs/QueryOptimization/docs/evidence.md), median of five runs. `check` passed for every variant.

| Route | No index | Route-only index | Chosen index |
| --- | --- | --- | --- |
| R-7 | 7.203 ms, 1007 buffers | 1.186 ms, 1011 buffers, sort | 0.089 ms, 23 buffers, no sort |
| R-0 | 12.893 ms, 1007 buffers | 6.550 ms, index not used | 0.084 ms, 24 buffers, no sort |

Plans: [baseline-r7.txt](labs/QueryOptimization/docs/baseline-r7.txt), [route-index-r7.txt](labs/QueryOptimization/docs/route-index-r7.txt), [route-index-r0.txt](labs/QueryOptimization/docs/route-index-r0.txt), [chosen-index-r7.txt](labs/QueryOptimization/docs/chosen-index-r7.txt).

**Cost.** It is the largest index (4408 kB). A rescheduled trip needs a new index entry, so it cannot be a HOT update. I did not measure this.

### Decision 2: a row lock on the trip for the last seat

**Chose.** `lab09.book` locks the trip with `FOR UPDATE`, checks the request id, status and capacity, then updates the trip and inserts the booking in one transaction.

**Alternative.** A conditional `UPDATE ... WHERE reserved_seats < capacity` without a prior lock. I also tried a table lock, an advisory lock and an optimistic check.

**Why it fits MobilityTicketing.** In CA1 we noted that two buyers of the last seat could both pass the capacity check ([week36-integrity-map.md](docs/week36-integrity-map.md)). Run 01a reproduced it: T-LAST ended with 1 reserved seat and 2 bookings. The conditional update and the row lock both stopped it. I chose the row lock because a repeated `request_id` then returns the first booking even if the trip is now full (`06b-replay.sql`, step 2), and a failure says why (full, not scheduled, missing). A conditional update returns zero rows and cannot say which.

**Evidence.** [evidence.md](labs/Transactions/docs/evidence.md), outputs in [docs/output/](labs/Transactions/docs/output/).

| Strategy | Same trip | Other trip |
| --- | --- | --- |
| Row lock | B waits 2.5 s, then "Trip T-LAST is full" | no wait |
| Conditional update | B waits 2.5 s, then "No seat available" | not tested |
| Table lock | B waits 2.5 s | B waits 2.5 s |
| Advisory lock | B waits 2.5 s | no wait |

The advisory lock did not help against code that skipped it (`03c-advisory-A-unsafe-B`: 1 reserved seat, 2 bookings). Locking two trips in opposite order gave `40P01` (`03d-deadlock`). Locking the lowest id first removed it (`03e-lock-order`).

**Cost.** Everyone booking the same trip waits until the first transaction ends, so it must stay short. Under REPEATABLE READ or SERIALIZABLE the lock can fail with `40001`, and the caller must repeat the whole transaction.

### Limitation or open question

I did not measure what the index in decision 1 costs on writes. The evidence only reasons about it. Trips are inserted, rescheduled and cancelled, so this matters.

Next I would run the same batch of reschedules and cancels on the fixture with the index and with only the primary key. I would compare the time, `n_tup_upd` and `n_tup_hot_upd` in `pg_stat_user_tables` for `lab08.trips`, and the index size afterwards. If writes slow down a lot, I would weigh that against the read gain above before keeping the index.

## Additional work

W46 and W47 are not required topics. Their evidence is in Danish and I did not re-run them.

- Distributed databases, replica set (W46): [scripts](labs/DistributedDatabases/scripts/), [evidence.md](labs/DistributedDatabases/docs/evidence.md)
- Data storage, S3 reports (W47): [ReportWorkflow.cs](labs/DataStorage/src/MobilityTicketing.Reports.Application/ReportWorkflow.cs), [evidence.md](labs/DataStorage/docs/evidence.md)

## Known gaps

- Redis (W41): the problem of a running search writing an old result back after a cancel is explained, not tested. Single-flight is not implemented, so ten parallel searches made ten MongoDB calls. PostgreSQL was not started, so the route, stop and seat values come from the seed file and the Lua seat counter is not linked to a real reservation. The 20 s expiry is my choice and was only compared with 300 s.
- Query optimization (W44): the write cost of the index is not measured.
- Transactions (W45): the two-session experiments were run once. Only `reset`, `check` and `inspect` were re-run for this submission. Write skew under REPEATABLE READ is not tested.
- W46 and W47: not re-run.
- The labs are copies of separate starter repositories, so they have no git history of their own. The original folders are still outside this repository.
