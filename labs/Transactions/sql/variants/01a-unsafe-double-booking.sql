-- Task 1a. Supplied unsafe scripts, run as they are, in one transaction.
-- psql variables: who, iso, delay, pause, hold, finish, trip_id, request_id, passenger_id
\timing on
SELECT pg_sleep(:delay) \gset
BEGIN ISOLATION LEVEL :iso;
\i /lab/sql/unsafe-read.sql
SELECT pg_sleep(:pause) \gset
\i /lab/sql/unsafe-write.sql
SELECT pg_sleep(:hold) \gset
:finish;
