using Microsoft.EntityFrameworkCore;
using MobilityTicketing.Lecture07.Contracts;
using MobilityTicketing.Lecture07.Data;

namespace MobilityTicketing.Lecture07.Commands;

public static class BookTripCommand
{
    public static async Task<BookingResult> ExecuteAsync(string connection, TimeProvider clock, string tripId, string requestId,
        CancellationToken ct = default)
    {
        DatabaseSession.RequireText(tripId, nameof(tripId));
        DatabaseSession.RequireText(requestId, nameof(requestId));
        return await DatabaseSession.WriteAsync(connection, "booking:" + requestId, async db =>
        {
            // A saved request wins over the current trip state, so retries survive later cancellation.
            var existing = await db.Bookings.AsNoTracking().SingleOrDefaultAsync(b => b.RequestId == requestId, ct);
            if (existing is not null)
            {
                var original = new BookingReceipt(existing.RequestId, existing.TripId, existing.BookedAtUtc);
                return existing.TripId == tripId
                    ? new BookingResult(BookingStatus.AlreadyBooked, original)
                    : new BookingResult(BookingStatus.RequestConflict);
            }

            var trip = await DatabaseSession.LockTripAsync(db, tripId, ct);
            if (trip is null) return new BookingResult(BookingStatus.NotFound);
            if (trip.Status != "Scheduled") return new BookingResult(BookingStatus.Cancelled);

            var bookedAt = Microseconds(clock.GetUtcNow().UtcDateTime);
            db.Bookings.Add(new Booking { RequestId = requestId, TripId = tripId, BookedAtUtc = bookedAt });
            return new BookingResult(BookingStatus.Booked, new BookingReceipt(requestId, tripId, bookedAt));
        }, ct);
    }

    // PostgreSQL keeps microseconds, so the returned time must not carry finer ticks.
    internal static DateTime Microseconds(DateTime utc) =>
        new(utc.Ticks - utc.Ticks % TimeSpan.TicksPerMicrosecond, DateTimeKind.Utc);
}
