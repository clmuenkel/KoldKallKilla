import test from "node:test";
import assert from "node:assert/strict";
import { parseGoogleProspectDetails, safeWebUrl } from "./google-prospect-details";
test("saved reviews preserve zero and distinguish unrated from missing data", () => {
  assert.deepEqual(parseGoogleProspectDetails("Google reviews: 0; rating: None"), { reviews: 0, rating: null, googleUrl: null, checked: null });
  assert.equal(parseGoogleProspectDetails("").reviews, null);
  const details = parseGoogleProspectDetails("REAL MONEY GETTERS | Google Maps via Outscraper | Checked 2026-12-10T00:00:00Z\nGoogle reviews: 12; rating: 4.7\nGoogle listing: https://www.google.com/maps/search/?api=1&query=Test");
  assert.equal(details.reviews, 12);
  assert.equal(details.rating, 4.7);
  assert.equal(details.checked, "12/10/2026");
  assert.ok(details.googleUrl?.startsWith("https://www.google.com/"));
});
test("links accept only web protocols", () => {
  for (const url of ["javascript:alert(1)", "data:text/html,test", "not a URL"]) assert.equal(safeWebUrl(url), null);
  assert.equal(safeWebUrl("https://example.com"), "https://example.com/");
});
