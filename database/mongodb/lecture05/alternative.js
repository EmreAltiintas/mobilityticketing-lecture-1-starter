// LAB05 alternative.js
//
// Builds mobility.journey_search_by_trip: one document per departure,
// _id = "<cityId>:<routeId>:<fromStopId>:<toStopId>:<tripId>", flattened
// out of the ten departures in the journey_search fixture. Adds a compound
// index on (cityId, fromStopId, toStopId, departureUtc), runs the same six
// search cases against both collections to confirm identical results, then
// cancels LAB05-T-OK in the new model and reports which documents changed.
load("/scripts/lecture05/reset.js");
db = db.getSiblingDB("mobility");

let failures = 0;
function report(ok, msg) {
  print((ok ? "PASS - " : "FAIL - ") + msg);
  if (!ok) failures++;
}

print("=== alternative.js: build journey_search_by_trip ===");
db.journey_search_by_trip.drop();

const docs = [];
db.journey_search.find({}).forEach(function (leg) {
  leg.departures.forEach(function (dep) {
    docs.push({
      _id: leg.cityId + ":" + leg.routeId + ":" + leg.fromStopId + ":" + leg.toStopId + ":" + dep.tripId,
      cityId: leg.cityId,
      routeId: leg.routeId,
      fromStopId: leg.fromStopId,
      toStopId: leg.toStopId,
      tripId: dep.tripId,
      departureUtc: dep.departureUtc,
      arrivalUtc: dep.arrivalUtc,
      status: dep.status,
      availableSeats: dep.availableSeats,
      price: dep.price,
      currency: dep.currency,
      schemaVersion: NumberInt(1)
    });
  });
});
db.journey_search_by_trip.insertMany(docs);
db.journey_search_by_trip.createIndex({ cityId: 1, fromStopId: 1, toStopId: 1, departureUtc: 1 });

const count = db.journey_search_by_trip.countDocuments({});
print("journey_search_by_trip document count: " + count);
report(count === 10, "fixture produced exactly 10 documents in journey_search_by_trip");

function searchByTrip(cityId, fromStopId, toStopId, start, end) {
  if (!cityId || !fromStopId || !toStopId) {
    throw new Error("cityId, fromStopId and toStopId must all be non-empty");
  }
  if (!(start instanceof Date) || !(end instanceof Date) || end <= start) {
    throw new Error("end must be a Date strictly after start");
  }
  return db.journey_search_by_trip
    .find(
      { cityId: cityId, fromStopId: fromStopId, toStopId: toStopId, status: "Scheduled", departureUtc: { $gte: start, $lt: end } },
      { _id: 0, schemaVersion: 0 }
    )
    .sort({ departureUtc: 1 })
    .toArray();
}

function searchLegacyTripIds(cityId, fromStopId, toStopId, start, end) {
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

print("\n=== alternative.js: same six search cases against both collections ===");
const cases = [
  ["CPH", "STOP-NORREPORT", "STOP-AIRPORT", ISODate("2026-10-01T06:00:00Z"), ISODate("2026-10-01T07:00:00Z"), ["LAB05-T-OK"]],
  ["CPH", "STOP-NORREPORT", "STOP-AIRPORT", ISODate("2026-10-01T06:00:00Z"), ISODate("2026-10-01T06:20:00Z"), []],
  ["CPH", "STOP-NORREPORT", "STOP-AIRPORT", ISODate("2026-10-01T06:20:00Z"), ISODate("2026-10-01T07:00:00Z"), ["LAB05-T-OK"]],
  ["CPH", "STOP-AIRPORT", "STOP-NORREPORT", ISODate("2026-10-01T06:00:00Z"), ISODate("2026-10-01T07:00:00Z"), ["LAB05-T-E"]],
  ["CPH", "STOP-NORREPORT", "STOP-AIRPORT", ISODate("2026-10-03T00:00:00Z"), ISODate("2026-10-04T00:00:00Z"), ["LAB05-T-F"]],
  ["CPH", "STOP-NORREPORT", "STOP-NO-MATCH", ISODate("2026-10-01T06:00:00Z"), ISODate("2026-10-01T07:00:00Z"), []]
];

cases.forEach(function (c, i) {
  const cityId = c[0], from = c[1], to = c[2], start = c[3], end = c[4], expected = c[5];
  const byTripResult = searchByTrip(cityId, from, to, start, end).map(function (d) { return d.tripId; });
  const legacyResult = searchLegacyTripIds(cityId, from, to, start, end);
  const byTripOk = JSON.stringify(byTripResult) === JSON.stringify(expected);
  const matchOk = JSON.stringify(byTripResult) === JSON.stringify(legacyResult);
  print((i + 1) + ". " + from + " -> " + to + " : by_trip=" + JSON.stringify(byTripResult) + " legacy=" + JSON.stringify(legacyResult));
  report(byTripOk && matchOk, "case " + (i + 1) + " matches expected result and agrees with journey_search");
});

print("\n=== alternative.js: cancel LAB05-T-OK in journey_search_by_trip ===");
const cancelResult = db.journey_search_by_trip.updateMany({ tripId: "LAB05-T-OK" }, { $set: { status: "Cancelled" } });
const changedIds = db.journey_search_by_trip.find({ tripId: "LAB05-T-OK" }, { _id: 1 }).toArray().map(function (d) { return d._id; });
print("matchedCount=" + cancelResult.matchedCount + " modifiedCount=" + cancelResult.modifiedCount);
print("Documents changed: " + JSON.stringify(changedIds));
report(
  cancelResult.modifiedCount === 2 && changedIds.length === 2,
  "cancelling by tripId still touches two separate top-level documents (the Airport leg and the Central leg) -- " +
    "duplication by destination persists even in the one-document-per-departure model"
);

print(failures === 0 ? "\nalternative.js: ALL TESTS PASSED" : "\nalternative.js: " + failures + " TEST(S) FAILED");
