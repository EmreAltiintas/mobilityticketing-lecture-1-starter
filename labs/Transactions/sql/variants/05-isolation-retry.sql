-- Task 5. The unsafe read/write sequence under the isolation level in :iso.
-- Errors do not stop the script. SQLSTATE of the UPDATE is saved in :update_err.
-- On 40001 the whole transaction (read and write) is run again in a new transaction.
\set ON_ERROR_STOP off
\timing on
SELECT pg_sleep(:delay) \gset
BEGIN ISOLATION LEVEL :iso;
\i /lab/sql/unsafe-read.sql
SELECT pg_sleep(:pause) \gset
-- copy of unsafe-write.sql, so the SQLSTATE of the UPDATE can be saved before the INSERT
\if :can_book
UPDATE lab09.trips
SET reserved_seats = :seen_reserved + 1
WHERE id = :'trip_id';
\set update_err :LAST_ERROR_SQLSTATE
\echo SQLSTATE after UPDATE: :update_err

INSERT INTO lab09.bookings (request_id, passenger_id, trip_id)
VALUES (:'request_id', :'passenger_id', :'trip_id')
RETURNING id;
\else
\set update_err 00000
\echo The read found no available seat. No booking was written.
\endif
SELECT pg_sleep(:hold) \gset
:finish;
\set commit_err :LAST_ERROR_SQLSTATE
\echo SQLSTATE after finish: :commit_err
SELECT (:'update_err' = '40001' OR :'commit_err' = '40001') AS retry \gset
\if :retry
    \echo Serialization failure. Retrying the whole transaction.
    BEGIN ISOLATION LEVEL :iso;
    \i /lab/sql/unsafe-read.sql
    \i /lab/sql/unsafe-write.sql
    COMMIT;
\endif
