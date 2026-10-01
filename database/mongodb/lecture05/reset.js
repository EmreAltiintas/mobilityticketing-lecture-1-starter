// LAB05 "Journey Search" fixture.
//
// Drops and recreates mobility.journey_search with its validator and index,
// then (re)inserts the six LAB05:A..F documents. Safe to call repeatedly via
// load("/scripts/lecture05/reset.js") between scenarios in the other lab
// scripts -- everything here lives inside an IIFE so repeated loads never hit
// "already declared" errors on the const bindings below.
//
// Fixture shape: each document is one (cityId, routeId, fromStopId, toStopId)
// search leg with an embedded `departures` array. The same physical trip
// LAB05-T-OK is intentionally duplicated into both LAB05:A (Noerreport ->
// Airport) and LAB05:C (Noerreport -> Central), which is what later lets
// updates.js demonstrate the denormalization/consistency hazard of this
// document shape.
(function () {
  db = db.getSiblingDB("mobility");

  db.journey_search.drop();

  db.createCollection("journey_search", {
    validator: {
      $jsonSchema: {
        bsonType: "object",
        required: ["cityId", "routeId", "fromStopId", "toStopId", "departures"],
        properties: {
          cityId: { bsonType: "string" },
          routeId: { bsonType: "string" },
          fromStopId: { bsonType: "string" },
          toStopId: { bsonType: "string" },
          departures: {
            bsonType: "array",
            items: {
              bsonType: "object",
              required: [
                "tripId",
                "departureUtc",
                "arrivalUtc",
                "status",
                "availableSeats",
                "price",
                "currency"
              ],
              properties: {
                tripId: { bsonType: "string" },
                departureUtc: { bsonType: "date" },
                arrivalUtc: { bsonType: "date" },
                status: { enum: ["Scheduled", "Cancelled", "Delayed"] },
                availableSeats: { bsonType: "int", minimum: 0 },
                price: { bsonType: ["decimal", "double"] },
                currency: { bsonType: "string" }
              }
            }
          }
        }
      }
    },
    validationLevel: "strict",
    validationAction: "error"
  });

  db.journey_search.createIndex({ cityId: 1, fromStopId: 1, toStopId: 1 });

  const docs = [
    {
      _id: "LAB05:A",
      cityId: "CPH",
      routeId: "LINE-M2",
      fromStopId: "STOP-NORREPORT",
      toStopId: "STOP-AIRPORT",
      departures: [
        {
          tripId: "LAB05-T-OK",
          departureUtc: ISODate("2026-10-01T06:20:00Z"),
          arrivalUtc: ISODate("2026-10-01T06:35:00Z"),
          status: "Scheduled",
          availableSeats: NumberInt(42),
          price: NumberDecimal("35.00"),
          currency: "DKK"
        },
        {
          tripId: "LAB05-T-F",
          departureUtc: ISODate("2026-10-03T06:20:00Z"),
          arrivalUtc: ISODate("2026-10-03T06:35:00Z"),
          status: "Scheduled",
          availableSeats: NumberInt(50),
          price: NumberDecimal("35.00"),
          currency: "DKK"
        }
      ]
    },
    {
      _id: "LAB05:B",
      cityId: "CPH",
      routeId: "LINE-M1",
      fromStopId: "STOP-AIRPORT",
      toStopId: "STOP-NORREPORT",
      departures: [
        {
          tripId: "LAB05-T-E",
          departureUtc: ISODate("2026-10-01T06:40:00Z"),
          arrivalUtc: ISODate("2026-10-01T06:58:00Z"),
          status: "Scheduled",
          availableSeats: NumberInt(30),
          price: NumberDecimal("35.00"),
          currency: "DKK"
        },
        {
          tripId: "LAB05-T-AUX-B",
          departureUtc: ISODate("2026-10-01T06:10:00Z"),
          arrivalUtc: ISODate("2026-10-01T06:28:00Z"),
          status: "Cancelled",
          availableSeats: NumberInt(0),
          price: NumberDecimal("35.00"),
          currency: "DKK"
        }
      ]
    },
    {
      _id: "LAB05:C",
      cityId: "CPH",
      routeId: "LINE-M2",
      fromStopId: "STOP-NORREPORT",
      toStopId: "STOP-CENTRAL",
      departures: [
        {
          tripId: "LAB05-T-OK",
          departureUtc: ISODate("2026-10-01T06:20:00Z"),
          arrivalUtc: ISODate("2026-10-01T06:33:00Z"),
          status: "Scheduled",
          availableSeats: NumberInt(42),
          price: NumberDecimal("35.00"),
          currency: "DKK"
        },
        {
          tripId: "LAB05-T-AUX-C",
          departureUtc: ISODate("2026-10-01T07:50:00Z"),
          arrivalUtc: ISODate("2026-10-01T08:03:00Z"),
          status: "Scheduled",
          availableSeats: NumberInt(20),
          price: NumberDecimal("35.00"),
          currency: "DKK"
        }
      ]
    },
    {
      _id: "LAB05:D",
      cityId: "CPH",
      routeId: "LINE-M1",
      fromStopId: "STOP-CENTRAL",
      toStopId: "STOP-AIRPORT",
      departures: [
        {
          tripId: "LAB05-T-AUX-D",
          departureUtc: ISODate("2026-10-01T07:15:00Z"),
          arrivalUtc: ISODate("2026-10-01T07:35:00Z"),
          status: "Scheduled",
          availableSeats: NumberInt(25),
          price: NumberDecimal("35.00"),
          currency: "DKK"
        },
        {
          tripId: "LAB05-T-AUX-D2",
          departureUtc: ISODate("2026-10-01T09:15:00Z"),
          arrivalUtc: ISODate("2026-10-01T09:35:00Z"),
          status: "Scheduled",
          availableSeats: NumberInt(25),
          price: NumberDecimal("35.00"),
          currency: "DKK"
        }
      ]
    },
    {
      _id: "LAB05:E",
      cityId: "CPH",
      routeId: "LINE-M2",
      fromStopId: "STOP-AIRPORT",
      toStopId: "STOP-CENTRAL",
      departures: [
        {
          tripId: "LAB05-T-AUX-E",
          departureUtc: ISODate("2026-10-01T08:00:00Z"),
          arrivalUtc: ISODate("2026-10-01T08:18:00Z"),
          status: "Scheduled",
          availableSeats: NumberInt(33),
          price: NumberDecimal("35.00"),
          currency: "DKK"
        }
      ]
    },
    {
      _id: "LAB05:F",
      cityId: "CPH",
      routeId: "LINE-M2",
      fromStopId: "STOP-VANLOSE",
      toStopId: "STOP-NORREPORT",
      departures: [
        {
          tripId: "LAB05-T-AUX-F",
          departureUtc: ISODate("2026-10-01T05:30:00Z"),
          arrivalUtc: ISODate("2026-10-01T05:42:00Z"),
          status: "Scheduled",
          availableSeats: NumberInt(38),
          price: NumberDecimal("35.00"),
          currency: "DKK"
        }
      ]
    }
  ];

  db.journey_search.insertMany(docs);

  print(
    "LAB05 fixture reset: " +
      db.journey_search.countDocuments({}) +
      " documents in mobility.journey_search"
  );
})();
