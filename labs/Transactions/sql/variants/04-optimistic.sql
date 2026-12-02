-- Task 4. Optimistic check: the UPDATE only matches if reserved_seats is still the value we read.
-- If it matches nothing, roll back and retry the whole thing in a new transaction.
\timing on
SELECT pg_sleep(:delay) \gset
BEGIN ISOLATION LEVEL :iso;
SELECT reserved_seats AS seen FROM lab09.trips WHERE id = :'trip_id' \gset
\echo Attempt 1 read reserved_seats=:seen
SELECT pg_sleep(:pause) \gset
WITH u AS (
    UPDATE lab09.trips
    SET reserved_seats = reserved_seats + 1
    WHERE id = :'trip_id' AND status = 'Scheduled'
      AND reserved_seats = :seen AND reserved_seats < capacity
    RETURNING id
)
SELECT count(*) = 1 AS booked FROM u \gset
\if :booked
    INSERT INTO lab09.bookings (request_id, passenger_id, trip_id)
    VALUES (:'request_id', :'passenger_id', :'trip_id')
    RETURNING id;
    SELECT pg_sleep(:hold) \gset
    :finish;
\else
    \echo Attempt 1 matched no row. Rolling back and retrying in a new transaction.
    ROLLBACK;
    BEGIN ISOLATION LEVEL :iso;
    SELECT reserved_seats AS seen FROM lab09.trips WHERE id = :'trip_id' \gset
    \echo Attempt 2 read reserved_seats=:seen
    WITH u AS (
        UPDATE lab09.trips
        SET reserved_seats = reserved_seats + 1
        WHERE id = :'trip_id' AND status = 'Scheduled'
          AND reserved_seats = :seen AND reserved_seats < capacity
        RETURNING id
    )
    SELECT count(*) = 1 AS booked FROM u \gset
    \if :booked
        INSERT INTO lab09.bookings (request_id, passenger_id, trip_id)
        VALUES (:'request_id', :'passenger_id', :'trip_id')
        RETURNING id;
        COMMIT;
    \else
        \echo Attempt 2 matched no row either. The trip is full. No booking written.
        ROLLBACK;
    \endif
\endif
