# Lecture 5: MongoDB journey search results

Fixture: `mobility.journey_search`, six documents `LAB05:A`..`LAB05:F`, one
per `(cityId, routeId, fromStopId, toStopId)` search leg with an embedded
`departures` array. All departure times are UTC. `LAB05-T-OK` is
deliberately duplicated into both `LAB05:A` (Noerreport → Airport) and
`LAB05:C` (Noerreport → Central), modelling how a single physical trip fans
out into several destination-pair documents. That duplication is what
sections 4 and 6 below turn on. Run `setup.js` once, then any script
standalone; `updates.js` reloads `reset.js` between its own scenarios.

## 1. validation.js

Both intentionally invalid inserts are rejected by the collection's
`$jsonSchema` validator with error code **121** (`DocumentValidationFailure`):

- `departureUtc` as a string → `bsonType: "date"` mismatch.
- `availableSeats` as `NumberInt(-1)` → `minimum: 0` violated.

Neither insert left a document behind (the script only runs its cleanup
branch if an insert unexpectedly succeeds, which it did not).

## 2. search.js

`search(cityId, fromStopId, toStopId, start, end)` runs `$match` (with a
document-level `$elemMatch` pre-filter) → `$unwind` → `$match` (re-applied
per unwound element) → `$sort` on `departureUtc` → `$project`. `start` is
inclusive, `end` is exclusive, and only `status: "Scheduled"` departures are
returned. All six assignment cases pass, plus two guard-rail cases:

| # | Case | Result |
| --- | --- | --- |
| 1 | Noerreport → Airport, 06:00–07:00 | `["LAB05-T-OK"]` |
| 2 | same route, end=06:20 | `[]` |
| 3 | same route, start=06:20 | `["LAB05-T-OK"]` |
| 4 | Airport → Noerreport, 06:00–07:00 | `["LAB05-T-E"]` |
| 5 | Noerreport → Airport, Oct 3 window | `["LAB05-T-F"]` |
| 6 | toStopId = `STOP-NO-MATCH` | `[]` |
| 7 | empty `fromStopId` | throws |
| 8 | `end <= start` | throws |

## 3. search_bug.js

The buggy query matches `"departures.status": "Scheduled"` and
`"departures.departureUtc": {$gte, $lt}` as two **independent** top-level
conditions, without `$elemMatch`. Against the window
`[2026-10-01T06:00:00Z, 2026-10-01T06:30:00Z)`, document `LAB05:B` has:

- `LAB05-T-E`: `status=Scheduled`, `departureUtc=06:40` → satisfies the
  status condition, fails the time condition.
- `LAB05-T-AUX-B`: `status=Cancelled`, `departureUtc=06:10` → satisfies the
  time condition, fails the status condition.

No single departure satisfies both, so a correct query must exclude
`LAB05:B`. The buggy query matches it anyway (`["LAB05:B"]`), because each
condition is checked against the array as a whole: `LAB05-T-E` supplies
the status match, `LAB05-T-AUX-B` supplies the time match. Wrapping
both conditions in a single `$elemMatch` forces them onto the same array
element and correctly returns `[]`.

## 4. updates.js

**Cancel `LAB05-T-OK` everywhere (`arrayFilters`), run twice:**

| Run | matchedCount | modifiedCount |
| --- | --- | --- |
| 1 | 2 | 2 |
| 2 | 2 | 0 |

`matchedCount` is driven by the top-level filter `"departures.tripId":
"LAB05-T-OK"`, which still matches `LAB05:A` and `LAB05:C` on the second
run (the field value didn't change). `modifiedCount` is driven by
`arrayFilters: [{"elem.tripId": "LAB05-T-OK", "elem.status": "Scheduled"}]`.
After run 1 there is no more `Scheduled` element with that `tripId`, so
the array filter matches nothing and nothing gets `$set`, even though the
document itself still matches.

**Cancel only in `LAB05:A`:** searching Noerreport → Airport then returns
`[]` while Noerreport → Central still returns `["LAB05-T-OK"]`. The two
search documents disagree about whether the same physical trip is still
running, because the cancellation only touched one of the two documents
it's duplicated into. Repeating the same `updateOne` against `LAB05:C`
repairs it; both legs then agree (`[]`/`[]`).

**Move `LAB05-T-OK` to 07:05–07:25:** the 06:00–07:00 search now returns
`[]` and the 07:00–08:00 search returns `["LAB05-T-OK"]`.

**Price update, `cityId=CPH`, `routeId=LINE-M2`, `$set` to
`NumberDecimal("40.00")`:**

| Doc | routeId | Prices after update |
| --- | --- | --- |
| A | LINE-M2 | 40.00, 40.00 |
| B | LINE-M1 | 35.00, 35.00 |
| C | LINE-M2 | 40.00, 40.00 |
| D | LINE-M1 | 35.00, 35.00 |
| E | LINE-M2 | 40.00 |
| F | LINE-M2 | 40.00 |

`LAB05:D` is not touched because its `routeId` is `LINE-M1`, not
`LINE-M2`. The update's filter is exact on both `cityId` and `routeId`,
and `D` fails the second part regardless of which stops it connects. The
updated price field is still a `Decimal128` (verified with
`instanceof Decimal128`), so `$set` with `NumberDecimal(...)` preserved the
original datatype rather than coercing it to a double.

## 5. growth.js

`LAB05:GROWTH`, a copy of `LAB05:A`'s leg with a synthetic `departures`
array, measured with the `bsonsize()` shell helper:

| departures.length | bsonSize | bytes/departure |
| --- | --- | --- |
| 100 | 16,519 | 165.2 |
| 1,000 | 165,919 | 165.9 |

Growth is linear in the number of departures (~166 bytes each here), and
the document is deleted immediately after measuring. At this rate a
document would need roughly 96,000 departures to approach MongoDB's 16 MB
document limit, far more than a single OD pair's near-term timetable
would ever hold, but still not a design to leave unbounded. Two realistic
ways to cap it: (a) split into one document per `(leg, serviceDate)`
instead of one ever-growing array per leg, or (b) keep only a rolling
window of upcoming departures in this document and archive past ones
elsewhere (e.g. into `journey_search_by_trip`-style storage, which doesn't
have this growth problem at all; see section 6).

## 6. alternative.js

`journey_search_by_trip`: one document per departure, `_id =
"<cityId>:<routeId>:<fromStopId>:<toStopId>:<tripId>"`. The fixture
produces exactly 10 documents (the 10 departures across `LAB05:A`..`F`),
with a compound index on `(cityId, fromStopId, toStopId, departureUtc)`.
All six search cases return identical `tripId` lists from both
`journey_search_by_trip` (a plain `find` + `sort`, no `$unwind` needed) and
the original `journey_search` aggregation.

Cancelling `LAB05-T-OK` by `tripId` in this model still updates **two**
separate top-level documents (`CPH:LINE-M2:STOP-NORREPORT:STOP-AIRPORT:LAB05-T-OK`
and `CPH:LINE-M2:STOP-NORREPORT:STOP-CENTRAL:LAB05-T-OK`, `matchedCount=2,
modifiedCount=2`). Flattening to one-document-per-departure removes the
*array-vs-document* inconsistency risk from section 4 (there's no more
"cancelled in the array but not committed" case), but it does **not**
remove the duplication-by-destination itself: the same trip still exists as
two independent documents that both need updating.

**Comparison:**

| | `journey_search` (array-per-leg) | `journey_search_by_trip` (doc-per-departure) |
| --- | --- | --- |
| Writing the search query | Needs `$unwind` + a second `$match` to re-filter after unwinding | A single `find`, no aggregation pipeline needed |
| Data duplication | Same trip duplicated as array *elements* across legs it serves | Same trip duplicated as whole *documents* across legs it serves; duplication doesn't go away, it just moves to document granularity |
| Effect of a change (cancel/move/price) | Can be applied to one leg's array element and silently miss the sibling leg (section 4's disagreement) | Still has to be applied with a multi-document `updateMany`; same number of writes, but every write is a plain top-level `$set`, no `arrayFilters` |
| Document growth | Unbounded per leg as departures accumulate (section 5: ~166 bytes/departure, no natural ceiling) | Flat: one small, fixed-size document per departure, growth is in document *count*, not document *size* |

**Decision for next week:** continuing with `journey_search_by_trip`. The
query got simpler (no pipeline stages needed at all), the per-document size
is constant instead of growing without bound, and the two failure modes
observed in `updates.js` (an update that silently only reaches one array
element, and a document that keeps growing) both disappear. The remaining
cost carries into next week's design unchanged: the same multi-document
`updateMany` is still required whenever a trip changes, because the
destination-fan-out duplication is inherent to "journey search by OD pair"
and not a property of either document shape.

## Run order from a fresh reset

```
docker compose up -d --wait mongo
docker compose exec -T mongo mongosh mobility /scripts/lecture05/setup.js
docker compose exec -T mongo mongosh mobility /scripts/lecture05/validation.js
docker compose exec -T mongo mongosh mobility /scripts/lecture05/search.js
docker compose exec -T mongo mongosh mobility /scripts/lecture05/search_bug.js
docker compose exec -T mongo mongosh mobility /scripts/lecture05/updates.js
docker compose exec -T mongo mongosh mobility /scripts/lecture05/growth.js
docker compose exec -T mongo mongosh mobility /scripts/lecture05/alternative.js
```

| Script | Result |
| --- | --- |
| validation.js | PASS (2/2) |
| search.js | PASS (8/8) |
| search_bug.js | PASS (2/2) |
| updates.js | PASS (6/6) |
| growth.js | PASS (4/4) |
| alternative.js | PASS (8/8) |
