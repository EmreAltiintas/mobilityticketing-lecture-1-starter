// LAB05 updates.js
//
// Four independent scenarios, each starting from a fresh load() of
// reset.js so they never interfere with each other.
db = db.getSiblingDB("mobility");

let failures = 0;
function report(ok, msg) {
  print((ok ? "PASS - " : "FAIL - ") + msg);
  if (!ok) failures++;
}

function searchTripIds(cityId, fromStopId, toStopId, start, end) {
  return db.journey_search
    .aggregate([
      {
        $match: {
          cityId: cityId,
          fromStopId: fromStopId,
          toStopId: toStopId,
          departures: { $elemMatch: { status: "Scheduled", departureUtc: { $gte: start, $lt: end } } }
        }
      },
      { $unwind: "$departures" },
      { $match: { "departures.status": "Scheduled", "departures.departureUtc": { $gte: start, $lt: end } } },
      { $sort: { "departures.departureUtc": 1 } },
      { $project: { _id: 0, tripId: "$departures.tripId" } }
    ])
    .toArray()
    .map(function (d) { return d.tripId; });
}

// ---------------------------------------------------------------------------
// Scenario 1: cancel LAB05-T-OK everywhere, using arrayFilters. Run it twice
// to show matchedCount vs. modifiedCount.
// ---------------------------------------------------------------------------
load("/scripts/lecture05/reset.js");
print("\n=== Scenario 1: cancel LAB05-T-OK everywhere (arrayFilters) ===");

function cancelTOkEverywhere() {
  return db.journey_search.updateMany(
    { "departures.tripId": "LAB05-T-OK" },
    { $set: { "departures.$[elem].status": "Cancelled" } },
    { arrayFilters: [{ "elem.tripId": "LAB05-T-OK", "elem.status": "Scheduled" }] }
  );
}

const run1 = cancelTOkEverywhere();
print("Run 1 -> matchedCount=" + run1.matchedCount + " modifiedCount=" + run1.modifiedCount);
const run2 = cancelTOkEverywhere();
print("Run 2 -> matchedCount=" + run2.matchedCount + " modifiedCount=" + run2.modifiedCount);

report(
  run1.matchedCount === 2 && run1.modifiedCount === 2 && run2.matchedCount === 2 && run2.modifiedCount === 0,
  "matchedCount stays 2 (LAB05:A and LAB05:C both still contain tripId LAB05-T-OK) on both runs, " +
    "but modifiedCount drops to 0 on the second run (arrayFilters' elem.status: \"Scheduled\" no longer matches " +
    "anything -- the document-level filter and the array-level arrayFilter are evaluated separately)"
);

// ---------------------------------------------------------------------------
// Scenario 2: cancel only in LAB05:A, show the two searches disagree, repair.
// ---------------------------------------------------------------------------
load("/scripts/lecture05/reset.js");
print("\n=== Scenario 2: cancel LAB05-T-OK only in LAB05:A, then repair ===");

db.journey_search.updateOne(
  { _id: "LAB05:A", "departures.tripId": "LAB05-T-OK" },
  { $set: { "departures.$[elem].status": "Cancelled" } },
  { arrayFilters: [{ "elem.tripId": "LAB05-T-OK" }] }
);

const win0607 = [ISODate("2026-10-01T06:00:00Z"), ISODate("2026-10-01T07:00:00Z")];
const toAirport = searchTripIds("CPH", "STOP-NORREPORT", "STOP-AIRPORT", win0607[0], win0607[1]);
const toCentral = searchTripIds("CPH", "STOP-NORREPORT", "STOP-CENTRAL", win0607[0], win0607[1]);
print("Noerreport -> Airport: " + JSON.stringify(toAirport));
print("Noerreport -> Central: " + JSON.stringify(toCentral));
report(
  toAirport.length === 0 && toCentral.indexOf("LAB05-T-OK") !== -1,
  "searches disagree: the Airport leg no longer shows LAB05-T-OK, the Central leg still does " +
    "(same physical trip, duplicated across two search documents)"
);

db.journey_search.updateOne(
  { _id: "LAB05:C", "departures.tripId": "LAB05-T-OK" },
  { $set: { "departures.$[elem].status": "Cancelled" } },
  { arrayFilters: [{ "elem.tripId": "LAB05-T-OK" }] }
);
const toAirportFixed = searchTripIds("CPH", "STOP-NORREPORT", "STOP-AIRPORT", win0607[0], win0607[1]);
const toCentralFixed = searchTripIds("CPH", "STOP-NORREPORT", "STOP-CENTRAL", win0607[0], win0607[1]);
print("After repair -> Airport: " + JSON.stringify(toAirportFixed) + ", Central: " + JSON.stringify(toCentralFixed));
report(
  toAirportFixed.length === 0 && toCentralFixed.length === 0,
  "repaired: both legs now agree LAB05-T-OK is cancelled"
);

// ---------------------------------------------------------------------------
// Scenario 3: move LAB05-T-OK to 07:05-07:25 and verify with both windows.
// ---------------------------------------------------------------------------
load("/scripts/lecture05/reset.js");
print("\n=== Scenario 3: move LAB05-T-OK to 07:05-07:25 ===");

db.journey_search.updateMany(
  { "departures.tripId": "LAB05-T-OK" },
  {
    $set: {
      "departures.$[elem].departureUtc": ISODate("2026-10-01T07:05:00Z"),
      "departures.$[elem].arrivalUtc": ISODate("2026-10-01T07:25:00Z")
    }
  },
  { arrayFilters: [{ "elem.tripId": "LAB05-T-OK" }] }
);

const win0607b = searchTripIds("CPH", "STOP-NORREPORT", "STOP-AIRPORT", ISODate("2026-10-01T06:00:00Z"), ISODate("2026-10-01T07:00:00Z"));
const win0708 = searchTripIds("CPH", "STOP-NORREPORT", "STOP-AIRPORT", ISODate("2026-10-01T07:00:00Z"), ISODate("2026-10-01T08:00:00Z"));
print("06:00-07:00 -> " + JSON.stringify(win0607b));
print("07:00-08:00 -> " + JSON.stringify(win0708));
report(
  win0607b.length === 0 && win0708.indexOf("LAB05-T-OK") !== -1,
  "LAB05-T-OK moved out of the 06-07 window and into the 07-08 window"
);

// ---------------------------------------------------------------------------
// Scenario 4: price update for cityId=CPH, routeId=LINE-M2.
// ---------------------------------------------------------------------------
load("/scripts/lecture05/reset.js");
print("\n=== Scenario 4: price update for cityId=CPH, routeId=LINE-M2 ===");

db.journey_search.updateMany(
  { cityId: "CPH", routeId: "LINE-M2" },
  { $set: { "departures.$[].price": NumberDecimal("40.00") } }
);

const priceDocs = db.journey_search.find({}, { _id: 1, routeId: 1, "departures.price": 1 }).sort({ _id: 1 }).toArray();
priceDocs.forEach(function (d) {
  const prices = d.departures.map(function (x) { return x.price.toString(); });
  print(d._id + " (routeId=" + d.routeId + ") -> prices=" + JSON.stringify(prices));
});

const changed = ["LAB05:A", "LAB05:C", "LAB05:E", "LAB05:F"];
const unchanged = ["LAB05:B", "LAB05:D"];
let priceOk = true;
priceDocs.forEach(function (d) {
  const all40 = d.departures.every(function (x) { return x.price.toString() === "40.00"; });
  const all35 = d.departures.every(function (x) { return x.price.toString() === "35.00"; });
  if (changed.indexOf(d._id) !== -1 && !all40) priceOk = false;
  if (unchanged.indexOf(d._id) !== -1 && !all35) priceOk = false;
});
report(priceOk, "LAB05:A, C, E, F now price 40.00; LAB05:B, D (routeId=LINE-M1) stay at 35.00");

const samplePrice = priceDocs[0].departures[0].price;
report(samplePrice instanceof Decimal128, "price datatype preserved as Decimal128 after the update (constructor=" + samplePrice.constructor.name + ")");

print(failures === 0 ? "\nupdates.js: ALL TESTS PASSED" : "\nupdates.js: " + failures + " TEST(S) FAILED");
