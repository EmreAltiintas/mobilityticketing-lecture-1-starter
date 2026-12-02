-- One candidate at a time. Drop only the experimental indexes; the primary key (trips_pkey) stays.
drop index if exists lab08.trips_route_idx;
drop index if exists lab08.trips_route_departure_scheduled_idx;
drop index if exists lab08.trips_route_sched_dep_id_idx;

-- Candidate B (my own): partial composite. Equality on route_id, then the rows already in
-- (scheduled_departure_utc, id) order, so range + ORDER BY + LIMIT can be read straight off the index.
-- WHERE status = 'Scheduled' keeps cancelled trips out of the index.
create index trips_route_departure_scheduled_idx
    on lab08.trips (route_id, scheduled_departure_utc, id)
    where status = 'Scheduled';
analyze lab08.trips;
