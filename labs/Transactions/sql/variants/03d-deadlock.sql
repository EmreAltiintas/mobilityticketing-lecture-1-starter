-- Task 3d. Deliberate deadlock. Each session locks two trip rows in the order it is given.
-- A: first_trip=T-LAST second_trip=T-OTHER. B: the opposite.
\timing on
SELECT pg_sleep(:delay) \gset
BEGIN;
SELECT id FROM lab09.trips WHERE id = :'first_trip' FOR UPDATE;
SELECT pg_sleep(:pause) \gset
SELECT id FROM lab09.trips WHERE id = :'second_trip' FOR UPDATE;
SELECT pg_sleep(:hold) \gset
:finish;
