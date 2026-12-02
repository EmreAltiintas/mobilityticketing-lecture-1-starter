-- Task 6. One session, run after a reset. Replay on a full trip, then reuse of a request ID.
-- Errors do not stop the script. Each call is its own transaction.
\set ON_ERROR_STOP off
\pset pager off
BEGIN;
SELECT lab09.book('rep-1', 'passenger-A', 'T-LAST') AS first_call;
COMMIT;
BEGIN;
SELECT lab09.book('rep-1', 'passenger-A', 'T-LAST') AS replay_same_details;
COMMIT;
BEGIN;
SELECT lab09.book('rep-1', 'passenger-B', 'T-LAST') AS other_passenger;
ROLLBACK;
BEGIN;
SELECT lab09.book('rep-1', 'passenger-A', 'T-OTHER') AS other_trip;
ROLLBACK;
BEGIN;
SELECT lab09.book('rep-2', 'passenger-B', 'T-LAST') AS new_request_on_full_trip;
ROLLBACK;
BEGIN;
SELECT lab09.book('rep-3', 'passenger-A', 'T-CANCELLED') AS cancelled_trip;
ROLLBACK;
BEGIN;
SELECT lab09.book('rep-4', 'passenger-A', 'T-MISSING') AS missing_trip;
ROLLBACK;
