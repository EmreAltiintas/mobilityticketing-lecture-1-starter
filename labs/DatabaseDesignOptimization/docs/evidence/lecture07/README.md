# Results

Measured with `reset`, `scale`, `baseline` and `overview` using the default window (23 October 2026, 06:00 to 07:00 UTC).

| Data size | Read | Executed commands | Route entities | Trip entities | SQL log |
| --- | --- | ---: | ---: | ---: | --- |
| 4 routes / 9 trips | Baseline | 5 | 4 | 9 | [sql](logs/20261020T0728159956545Z-baseline-e3313625.sql) |
| 4 routes / 9 trips | Live board | 1 | 0 | 0 | [sql](logs/20261020T0728181169304Z-live-c3197733.sql) |
| 200 routes / 100,000 trips | Baseline | 201 | 200 | 100,000 | [sql](logs/20261020T0728269458882Z-baseline-e34762a1.sql) |
| 200 routes / 100,000 trips | Live board | 1 | 0 | 0 | [sql](logs/20261020T0728291312517Z-live-633e5ba8.sql) |

The baseline issues one query for the routes and one lazy query per route, so its calls grow with the route count and its entities grow with the trip count. The live board stays at one statement and loads no entities at either size.

## Operations in sequence

The full output of the README demo is in [demo-output.txt](demo-output.txt). The relevant steps:

| Step | Result |
| --- | --- |
| `publish morning` | `Published` |
| `book T201 campus-1` | `Booked`, receipt time 07:27:48.484433Z |
| `book T201 campus-1` again | `AlreadyBooked`, same receipt time |
| `cancel T102` | `Cancelled` |
| `rename R1 "City Ring"` | `Renamed` |
| `book T102 cancelled-1` | `Cancelled`, no receipt, exit code 2 |
| `overview` | R1 is City Ring, 1 trip, next 06:20 UTC ([sql](logs/20261020T0727594892121Z-live-ea93e6d9.sql)) |
| `snapshot morning` | R1 is still City Loop, 2 trips, next 06:00 UTC, original publication time ([sql](logs/20261020T0728015739849Z-snapshot-dfa51467.sql)) |
| `publish revised`, `snapshot revised` | R1 is City Ring, 1 trip, next 06:20 UTC ([sql](logs/20261020T0728058532193Z-snapshot-0c722d81.sql)) |

Snapshot reads executed 1 command and loaded 0 route and 0 trip entities.

## Tests

- Starter: 9 passed
- Acceptance: 38 passed
- Student: 6 passed, in [StudentTests.cs](../../../tests/MobilityTicketing.Lecture07.Tests/StudentTests.cs). They cover a sub-microsecond window, two plans published concurrently, rollback through `BeforePublishCommit`, booking racing a cancellation, a retry after cancellation, and rename trimming.

The design sketch and the comparison of designs are in [design.md](../../design.md).
