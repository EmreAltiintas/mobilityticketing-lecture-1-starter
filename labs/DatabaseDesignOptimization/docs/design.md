# Design decision

## Command and query paths

```
Queries (read-only, measured context from CreateContext)
  ReadOverviewAsync  -> LiveBoardQuery     -> routes, trips         (1 statement, DTO projection)
  ReadSnapshotAsync  -> ReadSnapshotQuery  -> snapshots, snapshot_routes (1 statement, header LEFT JOIN rows)

Commands (DatabaseSession.WriteAsync: advisory lock on key, then one transaction)
  CancelTripAsync    key "trip:{id}"        -> trips
  RenameRouteAsync   key "route:{id}"       -> routes
  BookTripAsync      key "booking:{req}"    -> bookings (reads trips FOR UPDATE)
  PublishSnapshotAsync key "snapshot:{id}"  -> snapshots + snapshot_routes (reads routes, trips)
```

`StudentApplication` only delegates. Each class lives in `Commands/` or `Queries/`.

## Tables

```
routes(id PK, short_name)                    trips(id PK, route_id FK, scheduled_departure_utc, status)
bookings(request_id PK, trip_id FK, booked_at_utc)

snapshots(id PK, from_utc, to_utc, published_at_utc)
snapshot_routes(snapshot_id FK, route_id, route_name, scheduled_trip_count, next_departure_utc,
                PK (snapshot_id, route_id))
```

`snapshot_routes` has no foreign key to `routes`. A snapshot stores copies of what the board showed, so a later rename cannot reach it. CHECK constraints keep the window positive and at most 24 hours, the count non-negative, and `next_departure_utc` null exactly when the count is 0.

## Compute live vs maintain a summary table

I compute the board on request. A cancellation then updates one cell, `trips.status`, and a rename updates one cell, `routes.short_name`. A summary table would add a second write to every cancellation, in the same transaction, and it would need a rebuild whenever the window changes. The default window would work, but any other window would not have rows, so the table would need one row set per window or it would fall back to a live query anyway. The live query is one statement over an indexed range (`trips_route_window`), so there is nothing to keep in sync and nothing that can drift. A summary table would only pay off if the board were read far more often than trips change and the live query became too slow.

An earlier published plan is preserved because publication copies the computed rows into `snapshot_routes` and nothing updates them afterwards. Cancel and rename never touch those tables.

## Transaction boundaries

```
Booking   [ lock key booking:{req}
            find booking by request id -> AlreadyBooked / RequestConflict
            SELECT ... FOR UPDATE on trip -> NotFound / Cancelled
            INSERT booking (Clock, truncated to microseconds) ]  commit

Publish   [ lock key snapshot:{id}
            find snapshot -> AlreadyPublished / SnapshotConflictException
            compute board (same statement as the live query)
            INSERT header + all detail rows
            Hooks.BeforePublishCommit ]  commit
```

Cancel uses the same row lock on the trip as booking, so a booking either sees the trip as scheduled and commits before the cancellation, or waits and then sees it as cancelled. Window and id validation run before the transaction opens, so invalid input never writes.

## Eager Include vs projection to RouteOverviewDto

| | `Routes.Include(r => r.Trips)` | Projection to `RouteOverviewDto` |
| --- | --- | --- |
| Columns loaded | all route columns and all trip columns | route id, name, one count, one min |
| Objects created | every `Route` and every `Trip` | one DTO per route |
| Database calls | 1 (join) or 2 (split query) | 1 |
| Filtering | in memory, after loading every trip | in the database, before the rows leave it |

At 200 routes and 100,000 trips, `Include` would still create 100,000 `Trip` objects and filter them in .NET, which is the same memory cost as the lazy baseline with fewer calls. The projection returns 200 small rows and creates no entities, so its cost does not grow with the number of trips outside the window. The measured numbers are in `docs/evidence/lecture07/README.md`.
