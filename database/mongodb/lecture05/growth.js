// LAB05 growth.js
//
// Builds LAB05:GROWTH as a copy of LAB05:A's leg with a synthetic
// `departures` array of n entries, measures bsonSize and departures.length
// at n=100 and n=1000, then deletes the document.
load("/scripts/lecture05/reset.js");
db = db.getSiblingDB("mobility");

let failures = 0;
function report(ok, msg) {
  print((ok ? "PASS - " : "FAIL - ") + msg);
  if (!ok) failures++;
}

function buildGrowthDoc(n) {
  const base = db.journey_search.findOne({ _id: "LAB05:A" });
  const departures = [];
  for (let i = 0; i < n; i++) {
    departures.push({
      tripId: "LAB05-T-GROWTH-" + i,
      departureUtc: new Date(Date.UTC(2026, 9, 1, 6, 0, 0) + i * 5 * 60 * 1000),
      arrivalUtc: new Date(Date.UTC(2026, 9, 1, 6, 15, 0) + i * 5 * 60 * 1000),
      status: "Scheduled",
      availableSeats: NumberInt(40),
      price: NumberDecimal("35.00"),
      currency: "DKK"
    });
  }
  return {
    _id: "LAB05:GROWTH",
    cityId: base.cityId,
    routeId: base.routeId,
    fromStopId: base.fromStopId,
    toStopId: base.toStopId,
    departures: departures
  };
}

function measure(n) {
  db.journey_search.deleteOne({ _id: "LAB05:GROWTH" });
  db.journey_search.insertOne(buildGrowthDoc(n));
  const doc = db.journey_search.findOne({ _id: "LAB05:GROWTH" });
  const size = bsonsize(doc);
  print(
    n + " departures -> bsonSize=" + size + " bytes (" +
      (size / doc.departures.length).toFixed(1) + " bytes/departure), departures.length=" + doc.departures.length
  );
  return { size: size, length: doc.departures.length };
}

print("=== growth.js: LAB05:GROWTH document size vs. departures.length ===");
const at100 = measure(100);
const at1000 = measure(1000);

db.journey_search.deleteOne({ _id: "LAB05:GROWTH" });
const remaining = db.journey_search.countDocuments({ _id: "LAB05:GROWTH" });
print("Cleanup: LAB05:GROWTH deleted, remaining count=" + remaining);

report(at100.length === 100, "n=100 produced exactly 100 departures");
report(at1000.length === 1000, "n=1000 produced exactly 1000 departures");
report(at1000.size > at100.size, "bsonSize grows with departures.length (100 -> " + at100.size + " bytes, 1000 -> " + at1000.size + " bytes)");
report(remaining === 0, "LAB05:GROWTH removed after measurement");

print(failures === 0 ? "\ngrowth.js: ALL TESTS PASSED" : "\ngrowth.js: " + failures + " TEST(S) FAILED");
