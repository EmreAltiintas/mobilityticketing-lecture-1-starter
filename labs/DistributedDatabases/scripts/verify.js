// Your implementation. This function receives only successful query results.
// actual is a document or null; expected contains the four fields below.
// Return exactly: PresentMatches, PresentConflicts, or AbsentAtVerification.
// Compare _id, tripId, status and sourceVersion. Do not query or write here.
function compareChange(actual, expected) {
  // A successful query that returned no document.
  if (actual === null) return 'AbsentAtVerification';

  // A document was found. Wrong ID, a different value or a missing field is a conflict.
  if (actual._id !== expected._id) return 'PresentConflicts';
  for (const field of ['tripId', 'status', 'sourceVersion']) {
    if (actual[field] !== expected[field]) return 'PresentConflicts';
  }
  return 'PresentMatches';
}
