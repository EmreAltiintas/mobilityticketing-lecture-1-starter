namespace MobilityTicketing.Lecture07.Data;

public class SnapshotHeader
{
    public string Id { get; set; } = "";
    public DateTime FromUtc { get; set; }
    public DateTime ToUtc { get; set; }
    public DateTime PublishedAtUtc { get; set; }
    public virtual ICollection<SnapshotRouteRow> Routes { get; set; } = new List<SnapshotRouteRow>();
}

public class SnapshotRouteRow
{
    public string SnapshotId { get; set; } = "";
    public string RouteId { get; set; } = "";
    public string RouteName { get; set; } = "";
    public int ScheduledTripCount { get; set; }
    public DateTime? NextDepartureUtc { get; set; }
}
