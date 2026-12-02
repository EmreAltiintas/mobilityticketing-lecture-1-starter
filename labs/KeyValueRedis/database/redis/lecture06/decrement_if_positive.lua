-- KEYS[1] = availability key, ARGV[1] = seats to take (default 1)
-- Returns: new value after decrement, -1 if the stored value is not enough,
--          -2 if the key does not exist (availability unknown).
local current = redis.call('GET', KEYS[1])
if not current then
  return -2
end
local n = tonumber(ARGV[1]) or 1
if tonumber(current) >= n and tonumber(current) > 0 then
  return redis.call('DECRBY', KEYS[1], n)
end
return -1
