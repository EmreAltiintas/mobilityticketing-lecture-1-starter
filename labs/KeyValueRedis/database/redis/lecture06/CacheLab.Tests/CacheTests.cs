using StackExchange.Redis;
using Xunit;

public class CacheKeyTests
{
    static SearchRequest Req(string city = "CPH", string from = "STOP-NORREPORT",
        string to = "STOP-AIRPORT", string start = "2026-10-02T06:00:00Z",
        string end = "2026-10-02T07:00:00Z") =>
        new(city, from, to, DateTimeOffset.Parse(start), DateTimeOffset.Parse(end));

    [Fact]
    public void Key_contains_all_parts()
    {
        var k = CacheKey.Search(Req());
        foreach (var part in new[] { "search", "LAB06", "v2", "city:CPH", "origin:STOP-NORREPORT",
                     "destination:STOP-AIRPORT", "start:2026-10-02T06:00:00", "end:2026-10-02T07:00:00" })
            Assert.Contains(part, k);
    }

    [Fact]
    public void Morning_and_evening_differ() =>
        Assert.NotEqual(CacheKey.Search(Req()),
            CacheKey.Search(Req(start: "2026-10-02T18:00:00Z", end: "2026-10-02T19:00:00Z")));

    [Fact]
    public void Reverse_direction_differs() =>
        Assert.NotEqual(CacheKey.Search(Req()),
            CacheKey.Search(Req(from: "STOP-AIRPORT", to: "STOP-NORREPORT")));

    [Fact]
    public void Same_instant_in_other_offset_gives_same_key() =>
        Assert.Equal(CacheKey.Search(Req(start: "2026-10-02T06:00:00Z", end: "2026-10-02T07:00:00Z")),
            CacheKey.Search(Req(start: "2026-10-02T08:00:00+02:00", end: "2026-10-02T09:00:00+02:00")));

    [Fact]
    public void Stop_pairs_with_colon_do_not_collide() =>
        Assert.NotEqual(CacheKey.Search(Req(from: "A:B", to: "C")),
            CacheKey.Search(Req(from: "A", to: "B:C")));

    [Fact]
    public void Ids_are_case_sensitive() =>
        Assert.NotEqual(CacheKey.Search(Req(city: "CPH")), CacheKey.Search(Req(city: "cph")));

    [Theory]
    [InlineData("", "A", "B")]
    [InlineData("CPH", " ", "B")]
    [InlineData("CPH", "A", "")]
    public void Empty_ids_are_rejected(string c, string f, string t) =>
        Assert.Throws<ArgumentException>(() => CacheKey.Search(Req(city: c, from: f, to: t)));

    [Fact]
    public void End_not_after_start_is_rejected()
    {
        Assert.Throws<ArgumentException>(() => CacheKey.Search(
            Req(start: "2026-10-02T07:00:00Z", end: "2026-10-02T07:00:00Z")));
        Assert.Throws<ArgumentException>(() => CacheKey.Search(
            Req(start: "2026-10-02T07:00:00Z", end: "2026-10-02T06:00:00Z")));
    }
}

public class PayloadTests
{
    const string Item = "{\"cityId\":\"CPH\",\"routeId\":\"R\",\"fromStopId\":\"A\",\"toStopId\":\"B\"," +
        "\"tripId\":\"T1\",\"departureUtc\":\"2026-10-02T06:20:00+00:00\"," +
        "\"arrivalUtc\":\"2026-10-02T06:40:00+00:00\",\"availableSeats\":10,\"price\":36.00,\"currency\":\"DKK\"}";

    static string Doc(string items = "[" + Item + "]") =>
        "{\"schemaVersion\":2,\"cachedAtUtc\":\"2026-10-02T06:00:00Z\",\"items\":" + items + "}";

    [Fact]
    public void Valid_payload_parses() =>
        Assert.True(CachedJourneySearch.TryParse(Doc(), out var i) && i.Count == 1 && i[0].TripId == "T1");

    [Fact]
    public void Empty_items_is_valid() =>
        Assert.True(CachedJourneySearch.TryParse(Doc("[]"), out var i) && i.Count == 0);

    [Theory]
    [InlineData("not-json")]
    [InlineData("{\"schemaVersion\":1,\"cachedAtUtc\":\"x\",\"items\":[]}")]
    [InlineData("{\"schemaVersion\":2,\"cachedAtUtc\":\"x\"}")]
    [InlineData("{\"schemaVersion\":2,\"cachedAtUtc\":\"x\",\"items\":{}}")]
    [InlineData("{\"schemaVersion\":2,\"cachedAtUtc\":\"x\",\"items\":[{\"tripId\":\"T1\"}]}")]
    [InlineData("{\"schemaVersion\":2,\"cachedAtUtc\":\"x\",\"items\":[null]}")]
    [InlineData("[]")]
    public void Invalid_payloads_are_rejected(string text) =>
        Assert.False(CachedJourneySearch.TryParse(text, out _));
}

public class CacheAsideTests
{
    sealed class FakeSource : IJourneySource
    {
        public int Calls { get; private set; }
        public bool Fail;
        public Task<List<Journey>> Fetch(SearchRequest r)
        {
            Calls++;
            if (Fail) throw new TimeoutException("mongo down");
            return Task.FromResult(new List<Journey>());
        }
    }

    // Nothing listens on port 1, so every Redis call fails.
    static IDatabase DeadRedis() =>
        ConnectionMultiplexer.Connect(new ConfigurationOptions
        {
            EndPoints = { "127.0.0.1:1" },
            AbortOnConnectFail = false,
            ConnectTimeout = 200,
            AsyncTimeout = 200,
            ConnectRetry = 1
        }).GetDatabase();

    static readonly SearchRequest Q = new("CPH", "A", "B",
        DateTimeOffset.Parse("2026-10-02T06:00:00Z"), DateTimeOffset.Parse("2026-10-02T07:00:00Z"));

    [Fact]
    public async Task Redis_down_falls_back_to_mongo()
    {
        var src = new FakeSource();
        var logs = new List<string>();
        var db = DeadRedis();
        var o = await new CachedJourneySearch(src, () => db, logs.Add).Search(Q, TimeSpan.FromSeconds(20));
        Assert.Equal("MongoDB", o.Source);
        Assert.Equal(1, src.Calls);
        Assert.Contains(logs, l => l.StartsWith("cache unavailable"));
    }

    [Fact]
    public async Task Both_down_throws_instead_of_empty_list()
    {
        var src = new FakeSource { Fail = true };
        var db = DeadRedis();
        await Assert.ThrowsAsync<TimeoutException>(() =>
            new CachedJourneySearch(src, () => db, _ => { }).Search(Q, TimeSpan.FromSeconds(20)));
    }

    [Fact]
    public async Task Invalid_request_never_touches_redis_or_mongo()
    {
        var src = new FakeSource();
        var bad = Q with { End = Q.Start };
        await Assert.ThrowsAsync<ArgumentException>(() =>
            new CachedJourneySearch(src, () => throw new InvalidOperationException("redis touched"))
                .Search(bad, TimeSpan.FromSeconds(20)));
        Assert.Equal(0, src.Calls);
    }
}
