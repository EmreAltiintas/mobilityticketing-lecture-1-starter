using Microsoft.EntityFrameworkCore;
using MobilityTicketing.Lecture07.Contracts;
using Xunit;

namespace MobilityTicketing.Lecture07.Tests;

[Trait("Category", "Student")]
public class StudentTests : Fixture
{
    // Protects the microsecond rule: a window that PostgreSQL could not store exactly is rejected, never rounded.
    [Fact]
    public async Task Sub_microsecond_window_is_rejected_before_any_read_or_write()
    {
        var finer = new TimeWindow(Utc(6, 0).AddTicks(7), Utc(7, 0));
        var before = await State();

        await Assert.ThrowsAsync<ArgumentException>(() => App.ReadOverviewAsync(finer));
        await Assert.ThrowsAsync<ArgumentException>(() => App.PublishSnapshotAsync("fine", finer));

        Assert.Equal(before, await State());
        // The nearest valid microsecond is accepted, so the rule is about precision and not about the date.
        var valid = new TimeWindow(Utc(6, 0).AddTicks(10), Utc(7, 0));
        Assert.Equal(PublishResult.Published, await App.PublishSnapshotAsync("fine", valid));
    }

    // Protects plan isolation: two plans published at the same moment keep their own window and rows.
    [Fact]
    public async Task Two_different_plans_published_concurrently_keep_their_own_window_and_rows()
    {
        var later = new TimeWindow(Utc(7, 0), Utc(8, 0));
        var results = await Task.WhenAll(
            App.PublishSnapshotAsync("morning", TimeWindow.Morning),
            App.PublishSnapshotAsync("later", later));

        Assert.All(results, r => Assert.Equal(PublishResult.Published, r));
        var morning = await App.ReadSnapshotAsync("morning");
        var saved = await App.ReadSnapshotAsync("later");
        Assert.Equal(TimeWindow.Morning, morning.Window);
        AssertRows(Baseline, morning.Routes);
        Assert.Equal(later, saved.Window);
        Assert.Equal(1, saved.Routes[0].ScheduledTripCount);
        Assert.Equal(Utc(7, 0), saved.Routes[0].NextDepartureUtc);
    }

    // Protects atomic publication: a failure after the rows are written leaves no header and no detail rows.
    [Fact]
    public async Task Failure_before_commit_leaves_no_header_and_no_detail_rows()
    {
        var before = await State();
        var failing = new StudentApplication(Connection, Clock, new ApplicationHooks
        {
            BeforePublishCommit = () => throw new InvalidOperationException("simulated crash")
        });

        await Assert.ThrowsAsync<InvalidOperationException>(() => failing.PublishSnapshotAsync("half", TimeWindow.Morning));

        Assert.Equal(before, await State());
        // The id is still free, so a later retry publishes normally.
        Assert.Equal(PublishResult.Published, await App.PublishSnapshotAsync("half", TimeWindow.Morning));
    }

    // Protects the shared trip lock: a booking that races a cancellation never ends up on a cancelled trip unnoticed.
    [Fact]
    public async Task Bookings_racing_a_cancellation_agree_with_the_final_trip_state()
    {
        var requests = Enumerable.Range(0, 6).Select(i => $"race-{i}").ToArray();
        var bookings = requests.Select(r => App.BookTripAsync("T201", r)).ToArray();
        var cancel = App.CancelTripAsync("T201");

        await Task.WhenAll(bookings.Append<Task>(cancel));

        Assert.Equal(CancelResult.Cancelled, await cancel);
        var outcomes = (await Task.WhenAll(bookings)).Select(b => b.Status).ToArray();
        Assert.All(outcomes, s => Assert.True(s is BookingStatus.Booked or BookingStatus.Cancelled, s.ToString()));
        await using var db = Db();
        Assert.Equal(outcomes.Count(s => s == BookingStatus.Booked), await db.Bookings.CountAsync());
        var live = await App.ReadOverviewAsync(TimeWindow.Morning);
        Assert.Equal(1, live[1].ScheduledTripCount);
        Assert.Equal(Utc(6, 40), live[1].NextDepartureUtc);
    }

    // Protects idempotent booking: a retry after cancellation returns the first receipt, down to the stored microsecond.
    [Fact]
    public async Task Retry_after_cancellation_returns_the_original_receipt_with_microsecond_precision()
    {
        Clock.Now = Clock.Now.AddTicks(7);
        var first = await App.BookTripAsync("T201", "retry-1");
        await App.CancelTripAsync("T201");
        Clock.Now = Clock.Now.AddHours(1);

        var again = await App.BookTripAsync("T201", "retry-1");
        var conflict = await App.BookTripAsync("T202", "retry-1");

        Assert.Equal(BookingStatus.Booked, first.Status);
        Assert.Equal(0, first.Receipt!.BookedAtUtc.Ticks % TimeSpan.TicksPerMicrosecond);
        Assert.Equal(BookingStatus.AlreadyBooked, again.Status);
        Assert.Equal(first.Receipt, again.Receipt);
        Assert.Equal(BookingStatus.RequestConflict, conflict.Status);
    }

    // Protects the rename rule: names are trimmed, blank names are rejected and published plans keep the old name.
    [Fact]
    public async Task Rename_trims_rejects_blank_and_does_not_touch_a_published_plan()
    {
        await App.PublishSnapshotAsync("old-name", TimeWindow.Morning);

        await Assert.ThrowsAsync<ArgumentException>(() => App.RenameRouteAsync("R1", "   "));
        Assert.Equal(RenameResult.Renamed, await App.RenameRouteAsync("R1", "  City Ring  "));
        Assert.Equal(RenameResult.NotFound, await App.RenameRouteAsync("R9", "Nowhere"));

        Assert.Equal("City Ring", (await App.ReadOverviewAsync(TimeWindow.Morning))[0].RouteName);
        Assert.Equal("City Loop", (await App.ReadSnapshotAsync("old-name")).Routes[0].RouteName);
    }
}
