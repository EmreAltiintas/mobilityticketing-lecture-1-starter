-- Task 6. Calls the final lab09.book from sql/book.sql in one transaction.
\timing on
SELECT pg_sleep(:delay) \gset
BEGIN ISOLATION LEVEL :iso;
SELECT :'who' AS session, 'before book' AS step, to_char(clock_timestamp(), 'SS.MS') AS at;
SELECT lab09.book(:'request_id', :'passenger_id', :'trip_id') AS booking_id;
SELECT :'who' AS session, 'book returned' AS step, to_char(clock_timestamp(), 'SS.MS') AS at;
SELECT pg_sleep(:hold) \gset
SELECT :'who' AS session, 'finish' AS step, to_char(clock_timestamp(), 'SS.MS') AS at;
:finish;
