-- Task 3e. Same as 03d, but every session locks the lower trip id first.
\timing on
SELECT least(:'first_trip', :'second_trip') AS lo, greatest(:'first_trip', :'second_trip') AS hi \gset
SELECT pg_sleep(:delay) \gset
BEGIN;
SELECT id FROM lab09.trips WHERE id = :'lo' FOR UPDATE;
SELECT pg_sleep(:pause) \gset
SELECT id FROM lab09.trips WHERE id = :'hi' FOR UPDATE;
SELECT pg_sleep(:hold) \gset
:finish;
