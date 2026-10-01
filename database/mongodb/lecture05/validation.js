// LAB05 validation.js
//
// Two inserts that must be rejected by the $jsonSchema validator on
// mobility.journey_search (set up in reset.js), both with error code 121
// (DocumentValidationFailure):
//   1. departureUtc given as a string instead of a date.
//   2. availableSeats given as NumberInt(-1), violating the minimum: 0 rule.
// If either insert unexpectedly succeeds, the inserted document is removed
// before reporting FAIL, so the fixture is never left in a bad state.
load("/scripts/lecture05/reset.js");
db = db.getSiblingDB("mobility");

print("=== validation.js: invalid inserts must fail with code 121 ===");

let failures = 0;
function report(ok, msg) {
  print((ok ? "PASS - " : "FAIL - ") + msg);
  if (!ok) failures++;
}

function expectValidationFailure(label, doc) {
  try {
    db.journey_search.insertOne(doc);
    db.journey_search.deleteOne({ _id: doc._id });
    report(false, label + " (insert unexpectedly succeeded; document removed)");
  } catch (e) {
    const code = e.code !== undefined ? e.code : e.errInfo && e.errInfo.code;
    report(code === 121, label + " -> code=" + code + " message=" + e.message);
  }
}

expectValidationFailure("1. departureUtc as a string", {
  _id: "LAB05:VALIDATION-1",
  cityId: "CPH",
  routeId: "LINE-M2",
  fromStopId: "STOP-NORREPORT",
  toStopId: "STOP-AIRPORT",
  departures: [
    {
      tripId: "LAB05-T-BAD-DATE",
      departureUtc: "2026-10-01T06:20:00Z",
      arrivalUtc: ISODate("2026-10-01T06:35:00Z"),
      status: "Scheduled",
      availableSeats: NumberInt(10),
      price: NumberDecimal("35.00"),
      currency: "DKK"
    }
  ]
});

expectValidationFailure("2. availableSeats as NumberInt(-1)", {
  _id: "LAB05:VALIDATION-2",
  cityId: "CPH",
  routeId: "LINE-M2",
  fromStopId: "STOP-NORREPORT",
  toStopId: "STOP-AIRPORT",
  departures: [
    {
      tripId: "LAB05-T-BAD-SEATS",
      departureUtc: ISODate("2026-10-01T06:20:00Z"),
      arrivalUtc: ISODate("2026-10-01T06:35:00Z"),
      status: "Scheduled",
      availableSeats: NumberInt(-1),
      price: NumberDecimal("35.00"),
      currency: "DKK"
    }
  ]
});

print(failures === 0 ? "\nvalidation.js: ALL TESTS PASSED" : "\nvalidation.js: " + failures + " TEST(S) FAILED");
