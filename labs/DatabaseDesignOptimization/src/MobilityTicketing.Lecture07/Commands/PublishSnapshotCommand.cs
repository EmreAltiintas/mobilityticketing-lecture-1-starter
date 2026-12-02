using Microsoft.EntityFrameworkCore;
using MobilityTicketing.Lecture07.Contracts;
using MobilityTicketing.Lecture07.Data;
using MobilityTicketing.Lecture07.Queries;

namespace MobilityTicketing.Lecture07.Commands;

public static class PublishSnapshotCommand
{
    public static async Task<PublishResult> ExecuteAsync(string connection, TimeProvider clock, ApplicationHooks hooks,
        string snapshotId, TimeWindow window, CancellationToken ct = default)
    {
        DatabaseSession.RequireText(snapshotId, nameof(snapshotId));
        window.Validate();
        return await DatabaseSession.WriteAsync(connection, "snapshot:" + snapshotId, async db =>
        {
            var existing = await db.Snapshots.AsNoTracking().SingleOrDefaultAsync(s => s.Id == snapshotId, ct);
            if (existing is not null)
            {
                if (existing.FromUtc == window.FromUtc && existing.ToUtc == window.ToUtc)
                    return PublishResult.AlreadyPublished;
                throw new SnapshotConflictException(snapshotId);
            }

            // The board is computed in this transaction, so the saved rows match the saved window.
            var board = await LiveBoardQuery.ExecuteAsync(db, window, ct);
            db.Snapshots.Add(new SnapshotHeader
            {
                Id = snapshotId,
                FromUtc = window.FromUtc,
                ToUtc = window.ToUtc,
                PublishedAtUtc = BookTripCommand.Microseconds(clock.GetUtcNow().UtcDateTime),
                Routes = board.Select(r => new SnapshotRouteRow
                {
                    SnapshotId = snapshotId,
                    RouteId = r.RouteId,
                    RouteName = r.RouteName,
                    ScheduledTripCount = r.ScheduledTripCount,
                    NextDepartureUtc = r.NextDepartureUtc
                }).ToList()
            });
            return PublishResult.Published;
        }, ct, hooks.BeforePublishCommit);
    }
}
