# Evidence: The last seat

All runs use two psql sessions, A and B, started as parallel `docker compose exec` processes. The order is controlled with `pg_sleep`. B starts 0.8 to 1.5 s after A. The fixture was reset before every run, after both sessions had ended. Full output (with timing on) and `run.sh inspect` are in `docs/output/<run>.txt`.

Isolation is READ COMMITTED unless stated. "Waits" is the time of B's statement as psql prints it with timing on. Final is `reserved_seats` / number of bookings.

## 1. Double booking and the constraint

| Run | Iso | A | B | Waits | Errors | Final |
| --- | --- | --- | --- | --- | --- | --- |
| 01a-double-booking | RC | BEGIN, unsafe-read (0, can_book=t), sleep 3, unsafe-write (UPDATE 0+1, INSERT req-A), sleep 3, COMMIT | sleep 1, BEGIN, unsafe-read (0, can_book=t), sleep 3, unsafe-write (UPDATE, INSERT req-B), COMMIT | B UPDATE 2.0 s (until A commits) | none | T-LAST 1 / 2 bookings |
| 01b-unsafe-constraint | RC | as 01a, write copy uses `reserved_seats + 1` | as 01a with the copy | B UPDATE 2.0 s | B: 23514 `trips_check`, failing row (T-LAST, Scheduled, 1, 2) | T-LAST 1 / 1 booking (A only) |

The stale value is `seen_reserved = 0`. B read it before A committed and wrote back 0 + 1, so A's increment was lost. That is why there are two bookings and a counter of 1.

BEGIN and COMMIT only make each session's own changes atomic. They do not stop B from reading the old value. The CHECK accepted it because 1 is between 0 and the capacity 1, and the CHECK only looks at the new row.

In 01b the UPDATE uses the current row, so it becomes 2 and the CHECK fires. After the rollback `inspect` shows 1 booking and counter 1, so nothing from B is left. The constraint only protects `0 <= reserved_seats <= capacity`. It does not prove that the number of bookings equals the counter (01a). If the booking INSERT committed separately, a failing UPDATE would leave a booking without a reserved seat.

## 2. Conditional UPDATE

`02-conditional.sql`: `UPDATE ... WHERE id = ? AND status = 'Scheduled' AND reserved_seats < capacity RETURNING id INTO v_trip`, then `IF NOT FOUND THEN RAISE`. A and B book T-LAST.

| Run | A | B | Waits | Errors | Final |
| --- | --- | --- | --- | --- | --- |
| 02-conditional-A-COMMIT | BEGIN, book req-A, sleep 4, COMMIT | sleep 1.5, BEGIN, book req-B | B UPDATE 2.5 s | B: P0001 "No seat available on trip T-LAST" | T-LAST 1 / 1 (req-A) |
| 02-conditional-A-ROLLBACK | BEGIN, book req-A, sleep 4, ROLLBACK | sleep 1.5, BEGIN, book req-B, COMMIT | B UPDATE 2.5 s | none | T-LAST 1 / 1 (req-B, id 2) |

Prediction: B waits for A's row lock. If A commits B gets 0 rows, if A rolls back B gets the seat. Both were right.

The UPDATE decides the capacity, because the check is in its WHERE clause. Reading first is not enough since the value can change before the write (task 1). The conditional update does not avoid waiting, B waited 2.5 s in both runs. After the wait Postgres checks the WHERE again on the newest row. A zero-row result means no seat, not Scheduled, or no such trip, and it cannot say which.

## 3. Locks

All three read the trip after taking the lock, check status and capacity, then UPDATE and INSERT. A and B book T-LAST unless stated.

| Run | A | B | Waits | Errors | Final |
| --- | --- | --- | --- | --- | --- |
| 03a-row-lock-A-COMMIT | BEGIN, book req-A (FOR UPDATE), sleep 4, COMMIT | sleep 1.5, BEGIN, book req-B | B in book 2.5 s | B: P0001 "Trip T-LAST is full" | 1 / 1 (req-A) |
| 03a-row-lock-A-ROLLBACK | same, ROLLBACK | same | B 2.5 s | none | 1 / 1 (req-B) |
| 03b-table-lock-A-COMMIT | BEGIN, book req-A (LOCK TABLE EXCLUSIVE), sleep 4, COMMIT | same | B in book 2.5 s | B: P0001 "Trip T-LAST is full" | 1 / 1 (req-A) |
| 03b-table-lock-A-ROLLBACK | same, ROLLBACK | same | B 2.5 s | none | 1 / 1 (req-B) |
| 03c-advisory-A-COMMIT | BEGIN, book req-A (advisory 9009,1), sleep 4, COMMIT | same | B in book 2.5 s | B: P0001 "Trip T-LAST is full" | 1 / 1 (req-A) |
| 03c-advisory-A-ROLLBACK | same, ROLLBACK | same | B 2.5 s | none | 1 / 1 (req-B) |
| 03a-row-lock-B-T-OTHER | BEGIN, book T-LAST req-A, sleep 4, COMMIT | sleep 1.5, BEGIN, book T-OTHER req-B, COMMIT | none (about 1 ms) | none | T-LAST 1 / 1, T-OTHER 1 / 1 |
| 03b-table-lock-B-T-OTHER | same, table lock | same | B 2.5 s, until A finished | none | T-LAST 1 / 1, T-OTHER 1 / 1 |
| 03c-advisory-B-T-OTHER | same, advisory lock | same | none (about 1 ms) | none | T-LAST 1 / 1, T-OTHER 1 / 1 |
| 03c-advisory-A-unsafe-B | BEGIN, book req-A with advisory lock, sleep 4, COMMIT | sleep 1.5, BEGIN, unsafe-read (0, can_book=t), sleep 1, unsafe-write (UPDATE 0+1, INSERT req-B), COMMIT | B UPDATE 1.5 s (A's row lock) | none | T-LAST 1 / 2 bookings (counts_agree = f) |
| 03d-deadlock | BEGIN, FOR UPDATE T-LAST, sleep 2, FOR UPDATE T-OTHER (waits 2.0 s until B is aborted), COMMIT | sleep 1, BEGIN, FOR UPDATE T-OTHER, sleep 2, FOR UPDATE T-LAST | B's second lock 1.0 s, then fails | B: 40P01 deadlock detected. A continues and commits | no changes, 0 / 0 |
| 03e-lock-order | BEGIN, FOR UPDATE T-LAST, sleep 2, FOR UPDATE T-OTHER, COMMIT | sleep 1, BEGIN, lower id first: FOR UPDATE T-LAST (waits 1.0 s), sleep 2, FOR UPDATE T-OTHER, COMMIT | B's first lock 1.0 s | none | no changes, 0 / 0 |

An earlier 03d run (T-LAST and T-TWO) aborted A instead of B, so the victim is not fixed.

Row lock: B waited on the same trip but not on T-OTHER. Everyone booking the same trip waits as long as A keeps the transaction open, so the time between the lock and COMMIT should be short. Table lock: B waited 2.5 s on T-OTHER too, so bookings for different trips are serialized. Advisory lock: B waits in `pg_advisory_xact_lock` before touching any row, but the UPDATE row locks still exist. In the unsafe run B ignored the advisory lock, read 0, and only waited for A's row lock. Then it wrote the stale 0+1, giving 2 bookings and counter 1. So an advisory lock only protects code that takes it.

Deadlock: A held T-LAST and wanted T-OTHER, B held T-OTHER and wanted T-LAST. With the same order (lowest id first) B just waits for A and there is no cycle. After 40P01 the application should retry the whole transaction of the aborted session, a few times at most.

## 4. Optimistic check

`04-optimistic.sql`: read `reserved_seats` into `:seen` with `\gset`, then `UPDATE ... WHERE reserved_seats = :seen AND reserved_seats < capacity`. If no row matches: ROLLBACK and try again in a new transaction. Both sessions read (both see 0) before either writes.

| Run | A | B | Waits | Errors | Final |
| --- | --- | --- | --- | --- | --- |
| 04-optimistic-T-TWO-A-COMMIT | BEGIN, read 0, sleep 2, UPDATE, INSERT req-A, sleep 3, COMMIT | sleep 0.8, BEGIN, read 0, sleep 2, UPDATE (0 rows), ROLLBACK, BEGIN, read 1, UPDATE, INSERT req-B, COMMIT | B UPDATE 2.2 s | none, retry needed | T-TWO 2 / 2 |
| 04-optimistic-T-TWO-A-ROLLBACK | same, ROLLBACK | same, UPDATE matches, no retry | B UPDATE 2.2 s | none | T-TWO 1 / 1 (req-B) |
| 04-optimistic-T-LAST-A-COMMIT | same on T-LAST | same, retry reads 1 | B UPDATE 2.2 s | none, retry finds the trip full, no booking | T-LAST 1 / 1 (req-A) |
| 04-optimistic-T-LAST-A-ROLLBACK | same, ROLLBACK | same, UPDATE matches | B UPDATE 2.2 s | none | T-LAST 1 / 1 (req-B) |

B failed on T-TWO even though a seat was left, because the check is on the exact value and A had changed it. The retry read 1 and took the second seat. On T-LAST the retry read 1 and the trip was full. If A rolls back the value is the one B read, so B passes at once.

It is not lock free. B waited 2.2 s on A's row lock, the same as the conditional update. The difference is that B can fail and retry in cases where the conditional update would have succeeded (T-TWO, A commits).

If the count changes and later goes back to the same value, the check would not notice. A version column increased on every change would catch that.

## 5. REPEATABLE READ and SERIALIZABLE

`05-isolation-retry.sql`: the unsafe sequence with a copy of the write script, so the SQLSTATE of the UPDATE can be saved before the INSERT. A: BEGIN, read, sleep 3, UPDATE, INSERT, sleep 3, COMMIT. B: sleep 1, BEGIN, read, sleep 3, UPDATE. On 40001 the whole transaction (read and write) is run again.

| Run | Iso | B result | Waits | SQLSTATE | Retry | Final |
| --- | --- | --- | --- | --- | --- | --- |
| 05-repeatable-read-T-LAST | RR | "could not serialize access due to concurrent update" | B UPDATE 2.0 s | 40001 | read 1, can_book=f, no booking | T-LAST 1 / 1 (req-A) |
| 05-repeatable-read-T-TWO | RR | same | B UPDATE 2.0 s | 40001 | read 1, can_book=t, books req-B | T-TWO 2 / 2 |
| 05-serializable-T-LAST | SER | same | B UPDATE 2.0 s | 40001 | read 1, can_book=f, no booking | T-LAST 1 / 1 (req-A) |
| 05-serializable-T-TWO | SER | same | B UPDATE 2.0 s | 40001 | read 1, can_book=t, books req-B | T-TWO 2 / 2 |

A committed without errors in all four runs. After the 40001 the rest of B gave 25P02 (aborted transaction) and its COMMIT acted as ROLLBACK. The 25P02 lines come from the script running with `ON_ERROR_STOP` off.

B's snapshot was taken at its first read, so it cannot update a row that was changed and committed after that. Under READ COMMITTED it would have used the new row. Repeating only the UPDATE with the old value would write 0 + 1 again, which is the lost update from task 1, so the retry must read again. In the retries the T-TWO case saw 1 and booked, the T-LAST case saw a full trip.

The two levels look alike because both transactions update the same row, and that gives 40001 at both levels. I did not see a failure at commit under SERIALIZABLE. According to the PostgreSQL documentation (transaction isolation) Repeatable Read still allows write skew, where two transactions write different rows based on what they read. Protecting this counter therefore does not prove that rules over several rows are safe.

With 40001 the application rolls back and repeats the whole transaction (reads, decision, writes), for example up to 3 to 5 attempts with a short pause. If it keeps failing the passenger gets a "try again" message and no booking. An external payment should not be in the retry loop, since repeating it could charge twice. It should happen after the commit.

## 6. Final `sql/book.sql`

`lab09.book` locks the trip row with `FOR UPDATE`, looks up the request ID, checks status and capacity, then does UPDATE and INSERT. I chose the row lock because it only blocks the same trip, needs no key mapping, and works for any trip ID. A request that already exists with the same passenger and trip returns the old ID before status and capacity are checked, so replays work on full and cancelled trips. Another passenger or trip gives P0001.

| Run | A | B | Waits | Errors | Final |
| --- | --- | --- | --- | --- | --- |
| 06-same-request-T-TWO-A-COMMIT | BEGIN, book(req-X, pax-A, T-TWO) returns 1, sleep 4, COMMIT | sleep 1.5, BEGIN, book(req-X, pax-A, T-TWO), COMMIT | B in book 2.5 s | none, B returns 1 | T-TWO 1 / 1 (id 1) |
| 06-same-request-T-TWO-A-ROLLBACK | same, ROLLBACK | same | B 2.5 s | none, B returns 2 | T-TWO 1 / 1 (id 2) |
| 06-two-requests-T-LAST-A-COMMIT | BEGIN, book(req-A, pax-A, T-LAST), sleep 4, COMMIT | sleep 1.5, BEGIN, book(req-B, pax-B, T-LAST) | B 2.5 s | B: P0001 "Trip T-LAST is full" | T-LAST 1 / 1 (req-A) |

`06b-replay.sql` runs in one session after a reset, each call in its own transaction:

| Step | Call | Result |
| --- | --- | --- |
| 1 | book(rep-1, passenger-A, T-LAST), COMMIT | returns 1 |
| 2 | same again, trip is now full | returns 1, no new seat |
| 3 | book(rep-1, passenger-B, T-LAST) | P0001 "Request rep-1 was already used for another passenger or trip" |
| 4 | book(rep-1, passenger-A, T-OTHER) | same P0001 |
| 5 | book(rep-2, passenger-B, T-LAST) | P0001 "Trip T-LAST is full" |
| 6 | book(rep-3, passenger-A, T-CANCELLED) | P0001 "Trip T-CANCELLED is not scheduled" |
| 7 | book(rep-4, passenger-A, T-MISSING) | P0001 "Trip T-MISSING does not exist" |

Final: T-LAST 1 / 1 (rep-1, passenger-A), T-OTHER 0 / 0. Nothing changed after step 1. `run.sh check` passes.

B returns A's ID because it waits on the trip row, and after A commits it sees A's booking with the same request, passenger and trip. After A's rollback B gets ID 2, because the identity sequence is not rolled back.

A unique request ID does not stop two different requests from taking the last seat, since different requests have different IDs. The capacity check and the row lock do that. Checking for an existing ID before the insert is not enough alone, because two sessions can both check, both see nothing and both insert. The unique constraint is what cannot be raced.

## 7. AI review

Model: Claude (Sonnet 5.5), used in this session.

### Prompt

```
Review this PostgreSQL 17 booking function for concurrency and repeated-request errors.
Requirements: a trip never gets more bookings than its capacity, a Cancelled trip cannot
be booked, the same request ID with the same passenger and trip returns the original
booking ID (also if the trip is full or cancelled now), the same request ID with another
passenger or trip is rejected, the function does not commit, the schema is unchanged,
default isolation is READ COMMITTED.
Schema, function and one two-session trace are below.
Find one case the trace does not cover. Give an exact A/B schedule and predict the final
bookings, the counter and any SQLSTATE. State the assumption your suggestion tests.
```

### Schema

```sql
CREATE TABLE lab09.trips (
    id text PRIMARY KEY,
    status text NOT NULL CHECK (status IN ('Scheduled', 'Cancelled')),
    capacity integer NOT NULL CHECK (capacity > 0),
    reserved_seats integer NOT NULL DEFAULT 0,
    CHECK (reserved_seats >= 0 AND reserved_seats <= capacity)
);

CREATE TABLE lab09.bookings (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id text NOT NULL UNIQUE CHECK (length(request_id) > 0),
    passenger_id text NOT NULL CHECK (length(passenger_id) > 0),
    trip_id text NOT NULL REFERENCES lab09.trips(id),
    booked_at timestamptz NOT NULL DEFAULT now()
);
```

### Function

```sql
CREATE OR REPLACE FUNCTION lab09.book(
    p_request_id text,
    p_passenger_id text,
    p_trip_id text
)
RETURNS bigint
LANGUAGE plpgsql
AS $$
DECLARE
    v_trip lab09.trips%ROWTYPE;
    v_booking lab09.bookings%ROWTYPE;
    v_id bigint;
BEGIN
    SELECT * INTO v_trip FROM lab09.trips WHERE id = p_trip_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Trip % does not exist', p_trip_id;
    END IF;

    -- Replay: same request with the same details returns the original ID,
    -- even if the trip is full or cancelled now.
    SELECT * INTO v_booking FROM lab09.bookings WHERE request_id = p_request_id;
    IF FOUND THEN
        IF v_booking.passenger_id = p_passenger_id AND v_booking.trip_id = p_trip_id THEN
            RETURN v_booking.id;
        END IF;
        RAISE EXCEPTION 'Request % was already used for another passenger or trip', p_request_id;
    END IF;

    IF v_trip.status <> 'Scheduled' THEN
        RAISE EXCEPTION 'Trip % is not scheduled', p_trip_id;
    END IF;
    IF v_trip.reserved_seats >= v_trip.capacity THEN
        RAISE EXCEPTION 'Trip % is full', p_trip_id;
    END IF;

    UPDATE lab09.trips SET reserved_seats = reserved_seats + 1 WHERE id = p_trip_id;
    INSERT INTO lab09.bookings (request_id, passenger_id, trip_id)
    VALUES (p_request_id, p_passenger_id, p_trip_id)
    RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;
```

### Trace given to the AI: identical request on T-TWO, A commits (06-same-request-T-TWO-A-COMMIT)

Fixture just reset, T-TWO has capacity 2 and 0 reserved seats. READ COMMITTED. Times are seconds within the minute, taken from `clock_timestamp()`.

```
A  17.847  BEGIN
A  17.847  SELECT lab09.book('req-X', 'pax-A', 'T-TWO');   -> 1
A  17.849  (A sleeps 4 s with the transaction open)
B  19.349  BEGIN
B  19.349  SELECT lab09.book('req-X', 'pax-A', 'T-TWO');   -> waits
A  21.853  COMMIT
B  21.856  book returns 1 (waited 2.5 s)
B  21.856  COMMIT
Final: T-TWO reserved_seats = 1, bookings = 1 (id 1, req-X, pax-A)
```

Full output: `docs/output/06-same-request-T-TWO-A-COMMIT.txt`.


### My prediction (before reading the AI answer)

The trace looks correct. B waits for A on the T-TWO row, and after A commits it sees A's booking and returns the same ID. The weak spot is probably the same request ID on two different trips at the same time, since the sessions lock different rows.

### AI answer

The trace is correct. B waits on the `FOR UPDATE` lock, and after A commits the lookup on `request_id` is a new statement under READ COMMITTED, so it sees A's booking and returns ID 1. I found no way to exceed capacity under READ COMMITTED if all bookings use this function.

Not covered by the trace (assumption tested: "the row lock on the trip also protects the request ID"):

```
A: BEGIN; SELECT lab09.book('req-Y', 'pax-A', 'T-TWO');   -- leave open
B: BEGIN; SELECT lab09.book('req-Y', 'pax-A', 'T-OTHER');
A: COMMIT;   (second run: ROLLBACK)
```

Other weaknesses: under REPEATABLE READ or SERIALIZABLE the `FOR UPDATE` can give 40001 and the caller must retry. Direct writes to `trips` or `bookings` bypass the lock. Replays also take the row lock and wait behind other bookings.

### My prediction for the proposed test

B does not wait at first, since the lock on T-OTHER is free, and it finds no booking because A is uncommitted. It updates T-OTHER and waits in the INSERT on the unique index. If A commits, B gets 23505, T-TWO is 1 / 1 and T-OTHER is 0 / 0. If A rolls back, B returns ID 2, T-OTHER is 1 / 1 and T-TWO is 0 / 0.

### Actual result

READ COMMITTED, B starts 1.5 s after A. Output in `docs/output/07-ai-same-request-other-trip-A-COMMIT.txt` and `...-A-ROLLBACK.txt`.

| Run | A | B | Waits | Errors | Final |
| --- | --- | --- | --- | --- | --- |
| 07-ai-same-request-other-trip-A-COMMIT | BEGIN, book(req-Y, pax-A, T-TWO) returns 1, sleep 4, COMMIT | sleep 1.5, BEGIN, book(req-Y, pax-A, T-OTHER) | B in book 2.5 s | B: 23505 `bookings_request_id_key`, "Key (request_id)=(req-Y) already exists" | T-TWO 1 / 1 (id 1), T-OTHER 0 / 0 |
| 07-ai-same-request-other-trip-A-ROLLBACK | same, ROLLBACK | same, COMMIT | B in book 2.5 s | none, B returns 2 | T-OTHER 1 / 1 (id 2), T-TWO 0 / 0 |

The output does not show which statement in `book` waited. The error context points at the INSERT, and the trip lock on T-OTHER was free.

### Conclusion

The prediction was right in both runs. I keep `book.sql` as it is. The original booking is kept and the second request is rejected without leaving a booking or a seat. The only difference from the single-session case is that the error is 23505 and not the P0001 message.

The AI found the same-request-on-two-trips case and the experiment confirmed it. "Capacity cannot be exceeded under READ COMMITTED" is not a test result from the AI, it rests on my own tests in sections 3 and 6. Not tested: REPEATABLE READ or SERIALIZABLE with the final function, direct writes that bypass the function, and replays waiting for the lock.
