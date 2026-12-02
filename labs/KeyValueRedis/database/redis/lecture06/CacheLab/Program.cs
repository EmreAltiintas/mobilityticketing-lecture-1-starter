using System.Diagnostics;
using System.Text.Json;

// Usage: dotnet run --project database/redis/lecture06/CacheLab -- <command> [args]
//   uncached <morning|evening>
//   cached   <morning|evening> [ttlSeconds=20]
//   legacy   <morning|evening> [ttlSeconds=300]   (incomplete key, section 2 only)
//   key      <morning|evening>
//   probe                                          (Redis-down timing diagnostic)
//   concurrent [calls=10] [delayMs=200] [ttlSeconds=20]
var cmd = args.Length > 0 ? args[0] : "uncached";
var which = args.Length > 1 ? args[1] : "morning";

SearchRequest Window(string w) => w switch
{
    "morning" => new("CPH", "STOP-NORREPORT", "STOP-AIRPORT",
        DateTimeOffset.Parse("2026-10-02T06:00:00Z"), DateTimeOffset.Parse("2026-10-02T07:00:00Z")),
    "evening" => new("CPH", "STOP-NORREPORT", "STOP-AIRPORT",
        DateTimeOffset.Parse("2026-10-02T18:00:00Z"), DateTimeOffset.Parse("2026-10-02T19:00:00Z")),
    _ => throw new ArgumentException("window must be morning or evening")
};

string Ids(IEnumerable<Journey> items) =>
    "[" + string.Join(",", items.Select(i => i.TripId)) + "]";

void Report(string key, string src, IEnumerable<Journey> items, int calls, long ms) =>
    Console.WriteLine($"RESULT key={key} source={src} trips={Ids(items)} mongoCalls={calls} elapsedMs={ms}");

var mongo = new MongoJourneySearch();
var sw = Stopwatch.StartNew();
try
{
    switch (cmd)
    {
        case "uncached":
        {
            var items = await mongo.Fetch(Window(which));
            Report("(none)", "MongoDB", items, mongo.Calls, sw.ElapsedMilliseconds);
            break;
        }
        case "probe":
        {
            // Diagnostic: where does the time go when Redis is down?
            var t = Stopwatch.StartNew();
            var db = RedisConnection.Db;
            Console.WriteLine($"connect+GetDatabase {t.ElapsedMilliseconds} ms");
            t.Restart();
            try { await db.StringGetAsync("probe:LAB06"); }
            catch (Exception e) { Console.WriteLine($"GET failed {t.ElapsedMilliseconds} ms: {e.GetType().Name}: {e.Message}"); }
            break;
        }
        case "key":
            Console.WriteLine(CacheKey.Search(Window(which)));
            break;
        case "cached":
        {
            var ttl = TimeSpan.FromSeconds(args.Length > 2 ? int.Parse(args[2]) : 20);
            var outcome = await new CachedJourneySearch(mongo).Search(Window(which), ttl);
            Report(outcome.Key, outcome.Source, outcome.Items, mongo.Calls, sw.ElapsedMilliseconds);
            break;
        }
        case "legacy":
        {
            // Deliberately incomplete key from lab section 2: no start/end in the key.
            var ttl = TimeSpan.FromSeconds(args.Length > 2 ? int.Parse(args[2]) : 300);
            var q = Window(which);
            var key = $"search:LAB06:{q.CityId}:{q.FromStopId}:{q.ToStopId}";
            var db = RedisConnection.Db;
            var cached = await db.StringGetAsync(key);
            if (cached.HasValue && CachedJourneySearch.TryParse((string)cached!, out var hit))
            {
                Console.WriteLine($"hit {key}");
                Report(key, "Redis", hit, mongo.Calls, sw.ElapsedMilliseconds);
                break;
            }
            Console.WriteLine($"miss {key}");
            var fresh = await mongo.Fetch(q);
            await db.StringSetAsync(key, JsonSerializer.Serialize(new
            {
                schemaVersion = CachedJourneySearch.SchemaVersion,
                cachedAtUtc = DateTimeOffset.UtcNow,
                items = fresh
            }, CachedJourneySearch.Json), ttl);
            Report(key, "MongoDB", fresh, mongo.Calls, sw.ElapsedMilliseconds);
            break;
        }
        case "concurrent":
        {
            var n = args.Length > 1 ? int.Parse(args[1]) : 10;
            mongo.DelayMilliseconds = args.Length > 2 ? int.Parse(args[2]) : 200;
            var ttl = TimeSpan.FromSeconds(args.Length > 3 ? int.Parse(args[3]) : 20);
            var q = Window("morning");
            var search = new CachedJourneySearch(mongo, log: _ => { });
            var outcomes = await Task.WhenAll(Enumerable.Range(0, n).Select(_ => search.Search(q, ttl)));
            var events = string.Join(", ", outcomes.GroupBy(o => o.Event)
                .Select(g => $"{g.Key}={g.Count()}"));
            Console.WriteLine($"CONCURRENT calls={n} delayMs={mongo.DelayMilliseconds} " +
                              $"events=[{events}] mongoCalls={mongo.Calls} elapsedMs={sw.ElapsedMilliseconds} " +
                              $"trips={Ids(outcomes[0].Items)}");
            break;
        }
        default:
            Console.WriteLine("unknown command");
            return 1;
    }
    return 0;
}
catch (Exception e)
{
    // Visible failure. Never turned into an empty result.
    Console.WriteLine($"SEARCH FAILED after {sw.ElapsedMilliseconds} ms: {e.GetType().Name}: " +
                      e.Message.Split('\n')[0]);
    return 2;
}
