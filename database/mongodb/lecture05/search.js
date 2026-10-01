// LAB05 search.js
//
// search(cityId, fromStopId, toStopId, start, end): aggregate pipeline over
// mobility.journey_search. [start, end) is a half-open UTC interval (start
// inclusive, end exclusive). Only Scheduled departures are returned. Empty
// ids and end <= start are rejected before any query runs.
load("/scripts/lecture05/reset.js");
db = db.getSiblingDB("mobility");

function search(cityId, fromStopId, toStopId, start, end) {
  if (!cityId || !fromStopId || !toStopId) {
    throw new Error("cityId, fromStopId and toStopId must all be non-empty");
  }
  if (!(start instanceof Date) || !(end instanceof Date) || end <= start) {
    throw new Error("end must be a Date strictly after start");
  }

  return db.journey_search
    .aggregate([
      {
        $match: {
          cityId: cityId,
          fromStopId: fromStopId,
          toStopId: toStopId,
          departures: {
            $elemMatch: {
              status: "Scheduled",
              departureUtc: { $gte: start, $lt: end }
            }
          }
        }
      },
      { $unwind: "$departures" },
      {
        $match: {
          "departures.status": "Scheduled",
          "departures.departureUtc": { $gte: start, $lt: end }
        }
      },
      { $sort: { "departures.departureUtc": 1 } },
      {
        $project: {
          _id: 0,
          cityId: 1,
          routeId: 1,
          fromStopId: 1,
          toStopId: 1,
          tripId: "$departures.tripId",
          departureUtc: "$departures.departureUtc",
          arrivalUtc: "$departures.arrivalUtc",
          availableSeats: "$departures.availableSeats",
          price: "$departures.price",
          currency: "$departures.currency"
        }
      }
    ])
    .toArray();
}

function tripIds(results) {
  return results.map(function (r) {
    return r.tripId;
  });
}

let failures = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  print((ok ? "PASS" : "FAIL") + " - " + label + " -> " + JSON.stringify(actual));
  if (!ok) failures++;
}
function expectThrow(label, fn) {
  try {
    fn();
    print("FAIL - " + label + " (did not throw)");
    failures++;
  } catch (e) {
    print("PASS - " + label + " -> threw: " + e.message);
  }
}

print("=== search.js: the six assignment test cases ===");

check(
  "1. Noerreport -> Airport, 06:00-07:00 UTC",
  tripIds(search("CPH", "STOP-NORREPORT", "STOP-AIRPORT", ISODate("2026-10-01T06:00:00Z"), ISODate("2026-10-01T07:00:00Z"))),
  ["LAB05-T-OK"]
);

check(
  "2. same route, end=06:20 (exclusive) excludes T-OK",
  tripIds(search("CPH", "STOP-NORREPORT", "STOP-AIRPORT", ISODate("2026-10-01T06:00:00Z"), ISODate("2026-10-01T06:20:00Z"))),
  []
);

check(
  "3. same route, start=06:20 (inclusive) includes T-OK",
  tripIds(search("CPH", "STOP-NORREPORT", "STOP-AIRPORT", ISODate("2026-10-01T06:20:00Z"), ISODate("2026-10-01T07:00:00Z"))),
  ["LAB05-T-OK"]
);

check(
  "4. Airport -> Noerreport, 06:00-07:00 UTC",
  tripIds(search("CPH", "STOP-AIRPORT", "STOP-NORREPORT", ISODate("2026-10-01T06:00:00Z"), ISODate("2026-10-01T07:00:00Z"))),
  ["LAB05-T-E"]
);

check(
  "5. Noerreport -> Airport, Oct 3rd window",
  tripIds(search("CPH", "STOP-NORREPORT", "STOP-AIRPORT", ISODate("2026-10-03T00:00:00Z"), ISODate("2026-10-04T00:00:00Z"))),
  ["LAB05-T-F"]
);

check(
  "6. STOP-NO-MATCH yields no results",
  tripIds(search("CPH", "STOP-NORREPORT", "STOP-NO-MATCH", ISODate("2026-10-01T06:00:00Z"), ISODate("2026-10-01T07:00:00Z"))),
  []
);

print("\n=== search.js: input guard rails ===");

expectThrow("7. empty fromStopId is rejected", function () {
  search("CPH", "", "STOP-AIRPORT", ISODate("2026-10-01T06:00:00Z"), ISODate("2026-10-01T07:00:00Z"));
});

expectThrow("8. end <= start is rejected", function () {
  search("CPH", "STOP-NORREPORT", "STOP-AIRPORT", ISODate("2026-10-01T07:00:00Z"), ISODate("2026-10-01T06:00:00Z"));
});

print(failures === 0 ? "\nsearch.js: ALL TESTS PASSED" : "\nsearch.js: " + failures + " TEST(S) FAILED");
