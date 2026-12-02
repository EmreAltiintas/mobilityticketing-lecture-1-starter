-- Rewrite: the UTC calendar day as a half-open timestamptz interval, so the
-- column is compared directly instead of being converted per row.
-- [start of query_day, start of next day): midnight is included at the start, excluded at the end.
-- query_day is a UTC calendar date. result_limit is 20, or NULL for the full-day check.
select id, route_id, scheduled_departure_utc, status
from lab08.trips
where route_id = :'route_id'
  and status = 'Scheduled'
  and scheduled_departure_utc >= (:'query_day'::date::timestamp at time zone 'UTC')
  and scheduled_departure_utc <  ((:'query_day'::date + 1)::timestamp at time zone 'UTC')
order by scheduled_departure_utc, id
limit :result_limit;
