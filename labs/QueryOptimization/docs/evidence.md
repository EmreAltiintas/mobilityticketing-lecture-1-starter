# Query optimization notes

Everything here was measured with the README commands (one warm-up and five measured runs, Postgres 17 in Docker). Median and range are of the five Execution Time values. Plan files are in docs/. Timings of a few milliseconds are noisy, so I mostly trust the buffer counts.

| Route | Query / active index | Median ms | Range ms | Scan / filter / sort observation | Top-node shared hit / read buffers | Check passes? | Plan file |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R-7 | Baseline / primary key only | 7.203 | 6.485 to 7.514 | Seq Scan, 119,970 rows removed, Sort | 1007 / 0 | Yes | baseline-r7.txt |
| R-7 | Rewrite / primary key only | 8.631 | 6.782 to 18.204 | Seq Scan, 119,970 rows removed, Sort | 1007 / 0 | Yes | rewrite-r7.txt |
| R-7 | Rewrite / route-only index | 1.186 | 1.147 to 1.312 | Bitmap scan on route_id, 3,299 rows removed, 1001 heap blocks, Sort | 1011 / 0 | Yes | route-index-r7.txt |
| R-7 | Rewrite / chosen index | 0.089 | 0.080 to 0.093 | Index Scan, no filter, no Sort | 23 / 0 | Yes | chosen-index-r7.txt |
| R-0 | Baseline / primary key only | 12.893 | 12.561 to 16.342 | Seq Scan, 119,017 rows removed, Sort | 1007 / 0 | Yes | baseline-r0.txt |
| R-0 | Rewrite / primary key only | 7.238 | 6.873 to 8.147 | Seq Scan, 119,017 rows removed, Sort | 1007 / 0 | Yes | rewrite-r0.txt |
| R-0 | Rewrite / route-only index | 6.550 | 6.380 to 6.636 | Index not used, Seq Scan and Sort | 1007 / 0 | Yes | route-index-r0.txt |
| R-0 | Rewrite / chosen index | 0.084 | 0.075 to 0.094 | Index Scan, no filter, no Sort | 24 / 0 | Yes | chosen-index-r0.txt |

check printed PASS for all four comparisons (R-7 and R-0, first 20 and full day) for the rewrite and for every index. Everything was shared hit, there were no reads.

## What the baseline does

The baseline plan is Limit, Sort, Seq Scan. It reads all 1001 pages of trips and throws away almost everything (119,970 rows for R-7, 119,017 for R-0). The date test casts the column, so an index on the column could not be used.

I picked the discarded rows as the part to reduce. My prediction: with a plain range on the column and an index that starts with route_id and then departure time, Postgres can jump to the route and the day, read rows already in order and stop after 20. That should remove the filter and the sort and cut buffers from about 1000 to a few dozen.

## What happened

The rewrite alone did not change the plan. It is still a Seq Scan over the same pages with a Sort. Only the filter text and the cost estimate changed. The timings moved but are inside the noise (R-7 even had one 18 ms run). So the rewrite is what makes an index usable, not a speedup by itself.

The route-only index (832 kB) helped R-7 a bit, but it still fetched 1001 heap blocks and sorted, because one route's rows are spread over the whole table. For R-0 the planner ignored it, since R-0 is 75% of the table.

The partial composite index (4408 kB) removed both the filter and the sort. The route and day are an Index Cond, the index order is the ORDER BY, and the limit stops after 20 rows. Buffers went from 1007 to 23 and 24.

Sizes: primary key 2640 kB, route-only 832 kB, chosen index 4408 kB, table 8008 kB.

## Keep or remove?

- Index sizes: route-only 832 kB; chosen index 4408 kB.
- Index to keep (my own): trips_route_departure_scheduled_idx on (route_id, scheduled_departure_utc, id) where status = 'Scheduled'.
- One result that supports the decision: R-0 went from 1007 to 24 buffers and the Sort and filter nodes are gone, while the route-only index did nothing for R-0.
- One alternative rejected, and why: the route-only index. It is small, but R-7 still reads 1001 blocks and sorts, and R-0 does not use it at all.
- One cost of my choice: it is the biggest index, and it contains the departure time, so every reschedule has to update it and cannot be a HOT update.
- What changes for a scheduled departure (this is from how the indexes work, I did not benchmark writes):
  - Insert: one extra entry in this index, next to the primary key entry. A cancelled trip is not added.
  - Reschedule: the departure time is an index column, so a new entry is written and the old one stays dead until vacuum.
  - Cancel: the new row version no longer matches the where clause, so nothing new is added here. The old entry stays until vacuum. This is the cheapest of the three.

### My AI prompt

I filled this in with the real query, table, indexes and the R-7 baseline plan. It has the rewritten query (the index has to match it) but the plan is the original baseline plan. I sent it to a fresh Claude sub-agent that could not see the repo or my own index.

````text
I have a PostgreSQL 17 query that is slow and I want ONE index recommendation.
Give me exactly one CREATE INDEX statement (no alternatives), then 3-5 sentences on why it fits this query, and what it costs on write.

Query (the helper supplies :route_id, :query_day (a UTC date) and :result_limit = 20):

```sql
select id, route_id, scheduled_departure_utc, status
from lab08.trips
where route_id = :'route_id'
  and status = 'Scheduled'
  and scheduled_departure_utc >= (:'query_day'::date::timestamp at time zone 'UTC')
  and scheduled_departure_utc <  ((:'query_day'::date + 1)::timestamp at time zone 'UTC')
order by scheduled_departure_utc, id
limit :result_limit;
```

Table definition (120,008 rows; R-0 has ~75% of rows, R-1..R-9 share the rest; ~92 days of trips; ~7.7% are Cancelled):

```sql
create table lab08.trips (
    id bigint primary key,
    route_id text not null,
    scheduled_departure_utc timestamptz not null,
    status text not null check (status in ('Scheduled', 'Cancelled'))
);
```

Existing indexes: only the primary key, trips_pkey (btree on id, 2640 kB). No other indexes.

Data facts: on 2026-10-23, route R-7 has 38 Scheduled departures (of 3,337 R-7 trips in total) and R-0 has 991 (of ~90,000). The query returns the first 20 ordered by (scheduled_departure_utc, id).

Baseline plan for the ORIGINAL query (R-7), EXPLAIN (ANALYZE, BUFFERS):

```
                                                                               QUERY PLAN                                                                                
-------------------------------------------------------------------------------------------------------------------------------------------------------------------------
 Limit  (cost=3701.47..3701.51 rows=15 width=30) (actual time=7.187..7.189 rows=20 loops=1)
   Buffers: shared hit=1007
   ->  Sort  (cost=3701.47..3701.51 rows=15 width=30) (actual time=7.186..7.187 rows=20 loops=1)
         Sort Key: scheduled_departure_utc, id
         Sort Method: quicksort  Memory: 27kB
         Buffers: shared hit=1007
         ->  Seq Scan on trips  (cost=0.00..3701.18 rows=15 width=30) (actual time=0.160..7.165 rows=38 loops=1)
               Filter: ((route_id = 'R-7'::text) AND (status = 'Scheduled'::text) AND (((scheduled_departure_utc AT TIME ZONE 'UTC'::text))::date = '2026-10-23'::date))
               Rows Removed by Filter: 119970
               Buffers: shared hit=1001
 Planning:
   Buffers: shared hit=97
 Planning Time: 0.175 ms
 Execution Time: 7.203 ms
```

Workload note: trips are inserted, rescheduled (scheduled_departure_utc updated) and cancelled (status updated to 'Cancelled') regularly.
````

### AI suggestion and my decision

My own index is trips_route_departure_scheduled_idx. The AI suggested:

```sql
CREATE INDEX trips_route_sched_dep_id_idx
    ON lab08.trips (route_id, scheduled_departure_utc, id)
    WHERE status = 'Scheduled';
```

It is the same index as mine, only the name differs. I still tested it separately: check passed, R-7 median 0.081 ms with 23 buffers, R-0 median 0.091 ms with 24 buffers, same plan, same size (4408 kB). Files: ai-index-r7.txt and ai-index-r0.txt. I accepted it, and since it is identical I only keep one of them. The AI guessed the size at 3 to 4 MB, the real size is 4408 kB. The prompt already contained my rewritten query, so the agreement does not prove much.

## Partitioning

Plans are in partition-plans.txt (the script writes all of them to one file). Both layouts count 40,889 October events and 12 events for ticket 100, and the difference count is 0.

| Read | Plain-table plan | Partitions actually accessed | Same result? |
| --- | --- | --- | --- |
| October count | Index Only Scan on the primary key, 198 buffers, 3.9 ms | Only validations_oct (Seq Scan, 261 buffers, 4.1 ms) | Yes, 40,889 |
| Ticket 100 history | Seq Scan of the whole table, 771 buffers, 4.6 ms | validations_sep, validations_oct and validations_nov, all three | Yes, 12 rows, 0 differences |

October report: only validations_oct shows up, because the WHERE clause is on validated_utc, the partition key. The plain table was not slower, since its primary key (validated_utc, id) already narrows the range, and it used fewer buffers.

Ticket lookup: the query filters on ticket_id and does not mention validated_utc. Postgres cannot tell which month holds ticket 100, so it cannot skip any partition and scans all three. That costs the same as the plain table (766 against 771 buffers).

My view: for these two reads monthly partitions do not win. The report is already fine on the plain table, and the ticket lookup needs a ticket_id index, not partitions. Partitions become worth it if the operator must remove old months. DETACH or DROP PARTITION removes a month without touching its rows, while DELETE has to go through about 40,000 rows a month and leaves dead tuples for vacuum. I did not measure that, it is from how Postgres works. I would only choose monthly partitions if removing old months is a real requirement.

## Notes and deviations

- Git Bash on Windows changed the /lab path, so I ran the README commands with MSYS_NO_PATHCONV=1. The commands are the same.
- The README matched the task. All counts and checks were as described.
- I ran a rolled-back style test of insert, reschedule and cancel only as a sanity check. The transaction was never committed and I checked afterwards that the data was unchanged.
- The database now has only the primary key and my index.
