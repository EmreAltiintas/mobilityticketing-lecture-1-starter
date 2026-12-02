-- Published dispatch plans: one header per plan and one detail row per route.
-- The detail rows copy the displayed values on purpose. There is no foreign key
-- to routes, so renaming a route later cannot change an earlier plan.
create table lab07.snapshots (
    id text primary key check (btrim(id) <> ''),
    from_utc timestamptz not null,
    to_utc timestamptz not null,
    published_at_utc timestamptz not null,
    check (to_utc > from_utc),
    check (to_utc - from_utc <= interval '24 hours')
);

create table lab07.snapshot_routes (
    snapshot_id text not null references lab07.snapshots(id) on delete cascade,
    route_id text not null check (btrim(route_id) <> ''),
    route_name text not null check (btrim(route_name) <> ''),
    scheduled_trip_count integer not null check (scheduled_trip_count >= 0),
    next_departure_utc timestamptz null,
    primary key (snapshot_id, route_id),
    check ((scheduled_trip_count = 0) = (next_departure_utc is null))
);
