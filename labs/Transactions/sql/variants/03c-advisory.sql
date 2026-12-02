-- Task 3c. Advisory lock per trip: T-LAST=1, T-TWO=2, T-CANCELLED=3, T-OTHER=4.
-- Only works if every writer takes the same lock.
-- psql variables: who, iso, delay, hold, finish, trip_id, request_id, passenger_id
\timing on
CREATE FUNCTION pg_temp.book(p_request_id text, p_passenger_id text, p_trip_id text)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
    v_trip lab09.trips%ROWTYPE;
    v_id bigint;
BEGIN
    PERFORM pg_advisory_xact_lock(9009, CASE p_trip_id
        WHEN 'T-LAST' THEN 1 WHEN 'T-TWO' THEN 2
        WHEN 'T-CANCELLED' THEN 3 WHEN 'T-OTHER' THEN 4 END);
    SELECT * INTO v_trip FROM lab09.trips WHERE id = p_trip_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Trip % does not exist', p_trip_id;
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

SELECT pg_sleep(:delay) \gset
BEGIN ISOLATION LEVEL :iso;
SELECT :'who' AS session, 'before book' AS step, to_char(clock_timestamp(), 'SS.MS') AS at;
SELECT pg_temp.book(:'request_id', :'passenger_id', :'trip_id') AS booking_id;
SELECT :'who' AS session, 'book returned' AS step, to_char(clock_timestamp(), 'SS.MS') AS at;
SELECT pg_sleep(:hold) \gset
SELECT :'who' AS session, 'finish' AS step, to_char(clock_timestamp(), 'SS.MS') AS at;
:finish;
