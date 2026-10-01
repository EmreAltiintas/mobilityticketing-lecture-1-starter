// LAB05 search_bug.js
//
// Demonstrates the classic array-field bug: matching "departures.status" and
// "departures.departureUtc" as two independent top-level conditions (no
// $elemMatch) lets MongoDB satisfy each condition against a *different*
// array element. Document LAB05:B has two departures:
//   - LAB05-T-E:      status=Scheduled, departureUtc=2026-10-01T06:40:00Z
//   - LAB05-T-AUX-B:  status=Cancelled, departureUtc=2026-10-01T06:10:00Z
// For the window [06:00, 06:30) UTC, neither departure alone satisfies both
// conditions (T-E is outside the window, T-AUX-B is Cancelled). The buggy
// query still matches LAB05:B because T-E supplies the status match and
// T-AUX-B supplies the time match. $elemMatch fixes it by requiring both
// conditions on the same array element.
load("/scripts/lecture05/reset.js");
db = db.getSiblingDB("mobility");

const windowStart = ISODate("2026-10-01T06:00:00Z");
const windowEnd = ISODate("2026-10-01T06:30:00Z");

let failures = 0;
function report(ok, msg) {
  print((ok ? "PASS - " : "FAIL - ") + msg);
  if (!ok) failures++;
}

print("=== Document LAB05:B departures vs. window [" + windowStart.toISOString() + ", " + windowEnd.toISOString() + ") ===");
const docB = db.journey_search.findOne({ _id: "LAB05:B" });
docB.departures.forEach(function (d) {
  const statusOk = d.status === "Scheduled";
  const timeOk = d.departureUtc >= windowStart && d.departureUtc < windowEnd;
  print(
    "tripId=" + d.tripId +
      " status=" + d.status + " (statusCondition=" + statusOk + ")" +
      " departureUtc=" + d.departureUtc.toISOString() + " (timeCondition=" + timeOk + ")"
  );
});
print("-> no single departure satisfies both conditions, so LAB05:B should NOT match a correct query.");

print("\n=== Buggy query: independent conditions, no $elemMatch ===");
const buggyIds = db.journey_search
  .find({
    cityId: "CPH",
    fromStopId: "STOP-AIRPORT",
    toStopId: "STOP-NORREPORT",
    "departures.status": "Scheduled",
    "departures.departureUtc": { $gte: windowStart, $lt: windowEnd }
  }, { _id: 1 })
  .toArray()
  .map(function (d) { return d._id; });
print("Buggy query matched: " + JSON.stringify(buggyIds));
report(buggyIds.indexOf("LAB05:B") !== -1, "bug reproduced: buggy query incorrectly matches LAB05:B");

print("\n=== Fixed query: $elemMatch requires both conditions on the same element ===");
const fixedIds = db.journey_search
  .find({
    cityId: "CPH",
    fromStopId: "STOP-AIRPORT",
    toStopId: "STOP-NORREPORT",
    departures: {
      $elemMatch: {
        status: "Scheduled",
        departureUtc: { $gte: windowStart, $lt: windowEnd }
      }
    }
  }, { _id: 1 })
  .toArray()
  .map(function (d) { return d._id; });
print("Fixed query matched: " + JSON.stringify(fixedIds));
report(fixedIds.indexOf("LAB05:B") === -1, "fix verified: $elemMatch correctly excludes LAB05:B");

print(failures === 0 ? "\nsearch_bug.js: ALL TESTS PASSED" : "\nsearch_bug.js: " + failures + " TEST(S) FAILED");
