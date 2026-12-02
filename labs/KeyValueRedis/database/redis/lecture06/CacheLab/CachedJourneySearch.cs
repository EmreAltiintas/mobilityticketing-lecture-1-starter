using System.Text.Json;
using StackExchange.Redis;

public interface IJourneySource
{
    int Calls { get; }
    Task<List<Journey>> Fetch(SearchRequest request);
}

public sealed record SearchOutcome(List<Journey> Items, string Source, string Event, string Key);

public static class RedisConnection
{
    // One shared multiplexer for the whole process.
    private static readonly Lazy<ConnectionMultiplexer> Shared = new(() =>
        ConnectionMultiplexer.Connect(new ConfigurationOptions
        {
            EndPoints = { "127.0.0.1:6379" },
            AbortOnConnectFail = false,
            ConnectTimeout = 500,
            AsyncTimeout = 500,
            ConnectRetry = 1,
            // Without this, commands wait 5000 ms in the backlog while Redis is down
            // (observed in docs/evidence/lecture06/README.md, section 6).
            BacklogPolicy = BacklogPolicy.FailFast
        }));

    public static IDatabase Db => Shared.Value.GetDatabase();
}

public sealed class CachedJourneySearch
{
    public const int SchemaVersion = 2;
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private readonly IJourneySource source;
    private readonly Func<IDatabase> db;
    private readonly Action<string> log;

    public CachedJourneySearch(IJourneySource source, Func<IDatabase>? db = null,
        Action<string>? log = null)
    {
        this.source = source;
        this.db = db ?? (() => RedisConnection.Db);
        this.log = log ?? Console.WriteLine;
    }

    public async Task<SearchOutcome> Search(SearchRequest request, TimeSpan ttl)
    {
        var key = CacheKey.Search(request); // validates input before Redis is touched
        var redisUsable = true;

        try
        {
            var cached = await db().StringGetAsync(key);
            if (cached.HasValue)
            {
                if (TryParse((string)cached!, out var items))
                {
                    log($"hit {key}");
                    return new SearchOutcome(items, "Redis", "hit", key);
                }
                log($"invalid {key}");
            }
            else
            {
                log($"miss {key}");
            }
        }
        catch (Exception e) when (e is RedisException or TimeoutException)
        {
            redisUsable = false;
            log($"cache unavailable (read): {e.GetType().Name}");
        }

        // MongoDB failures propagate. An error must never be shown as an empty result.
        var fresh = await source.Fetch(request);

        if (redisUsable)
        {
            try
            {
                var payload = JsonSerializer.Serialize(new
                {
                    schemaVersion = SchemaVersion,
                    cachedAtUtc = DateTimeOffset.UtcNow,
                    items = fresh
                }, Json);
                // Value and expiry in one command. Reads never touch the expiry.
                await db().StringSetAsync(key, payload, ttl);
            }
            catch (Exception e) when (e is RedisException or TimeoutException)
            {
                log($"cache unavailable (write): {e.GetType().Name}");
            }
        }

        return new SearchOutcome(fresh, "MongoDB", redisUsable ? "stored" : "bypass", key);
    }

    public static bool TryParse(string text, out List<Journey> items)
    {
        items = new List<Journey>();
        try
        {
            using var doc = JsonDocument.Parse(text);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return false;
            if (!root.TryGetProperty("schemaVersion", out var v) ||
                v.ValueKind != JsonValueKind.Number || !v.TryGetInt32(out var sv) ||
                sv != SchemaVersion) return false;
            if (!root.TryGetProperty("cachedAtUtc", out var at) ||
                at.ValueKind != JsonValueKind.String) return false;
            if (!root.TryGetProperty("items", out var arr) ||
                arr.ValueKind != JsonValueKind.Array) return false;

            var parsed = new List<Journey>();
            foreach (var el in arr.EnumerateArray())
            {
                var j = el.ValueKind == JsonValueKind.Object
                    ? el.Deserialize<Journey>(Json) : null;
                if (j is null || j.AvailableSeats < 0 || string.IsNullOrEmpty(j.TripId))
                    return false;
                parsed.Add(j);
            }
            items = parsed;
            return true;
        }
        catch (JsonException) { return false; }
    }
}
