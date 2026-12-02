-- Task 1b. Copy of unsafe-write.sql with reserved_seats + 1 and no capacity check.
-- The CHECK constraint is now the only protection.
\timing on
SELECT pg_sleep(:delay) \gset
BEGIN ISOLATION LEVEL :iso;
\i /lab/sql/unsafe-read.sql
SELECT pg_sleep(:pause) \gset
\if :can_book
UPDATE lab09.trips
SET reserved_seats = reserved_seats + 1
WHERE id = :'trip_id';

INSERT INTO lab09.bookings (request_id, passenger_id, trip_id)
VALUES (:'request_id', :'passenger_id', :'trip_id')
RETURNING id;
\else
\echo The read found no available seat. No booking was written.
\endif
SELECT pg_sleep(:hold) \gset
:finish;
