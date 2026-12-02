using System.Globalization;

public static class CacheKey
{
    public const string Prefix = "LAB06";
    public const string Version = "v2";

    // Percent-encodes ':' and other separators so that A:B / C and A / B:C stay different.
    private static string Part(string id) => Uri.EscapeDataString(id);

    // Always UTC, round-trip format, so 06:00Z and 08:00+02:00 give the same text.
    private static string Instant(DateTimeOffset t) =>
        t.UtcDateTime.ToString("O", CultureInfo.InvariantCulture);

    public static string Search(SearchRequest q)
    {
        Require(q.CityId, nameof(q.CityId));
        Require(q.FromStopId, nameof(q.FromStopId));
        Require(q.ToStopId, nameof(q.ToStopId));
        if (q.End <= q.Start)
            throw new ArgumentException("End must be after Start.", nameof(q));

        return $"search:{Prefix}:{Version}:city:{Part(q.CityId)}" +
               $":origin:{Part(q.FromStopId)}:destination:{Part(q.ToStopId)}" +
               $":start:{Instant(q.Start)}:end:{Instant(q.End)}";
    }

    private static void Require(string? value, string name)
    {
        if (string.IsNullOrWhiteSpace(value))
            throw new ArgumentException("Identifier must not be empty.", name);
    }
}
