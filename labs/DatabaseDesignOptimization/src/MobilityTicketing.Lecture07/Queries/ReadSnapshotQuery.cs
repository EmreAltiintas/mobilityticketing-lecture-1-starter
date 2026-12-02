using Microsoft.EntityFrameworkCore;
using MobilityTicketing.Lecture07.Contracts;
using MobilityTicketing.Lecture07.Data;

namespace MobilityTicketing.Lecture07.Queries;

public static class ReadSnapshotQuery
{
    // Header and detail rows come back in one statement; routes and trips are never touched.
    public static async Task<PublishedSnapshot> ExecuteAsync(LectureDbContext db, string snapshotId, CancellationToken ct = default)
    {
        DatabaseSession.RequireText(snapshotId, nameof(snapshotId));
        var header = await db.Snapshots.AsNoTracking()
            .Include(s => s.Routes.OrderBy(r => r.RouteId))
            .Where(s => s.Id == snapshotId)
            .SingleOrDefaultAsync(ct) ?? throw new SnapshotNotFoundException(snapshotId);
        var rows = header.Routes
            .Select(r => new RouteOverviewDto(r.RouteId, r.RouteName, r.ScheduledTripCount, r.NextDepartureUtc))
            .ToList();
        return new PublishedSnapshot(header.Id, new TimeWindow(header.FromUtc, header.ToUtc), header.PublishedAtUtc, rows);
    }
}
