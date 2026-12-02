-- Final version. The trip row is locked first (FOR UPDATE), so everyone booking the
-- same trip queues up and the reads below are never stale. The function runs in the
-- caller's transaction and does not commit.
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
