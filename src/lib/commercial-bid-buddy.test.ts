import { test } from "node:test";
import assert from "node:assert/strict";

test("BidBuddy excludes paused, converted, exhausted and closed contacts without changing them", async () => {
  const module = await import("./commercial-bid-buddy").catch(() => null);
  assert.ok(module, "BidBuddy eligibility must be implemented");
  for (const dialer_status of ["paused", "converted", "exhausted"]) {
    const contact = { stage: "fresh", status: "active", dialer_status, total_calls: 0, company_id: null };
    assert.equal(module.isBidBuddyCallable(contact, new Set()), false);
    assert.equal(contact.dialer_status, dialer_status);
  }
  for (const stage of ["won", "lost"]) {
    assert.equal(module.isBidBuddyCallable({ stage, status: "active", dialer_status: "active", total_calls: 0, company_id: null }, new Set()), false);
  }
});

test("BidBuddy respects company pauses and call limits, but accepts fresh contacts", async () => {
  const module = await import("./commercial-bid-buddy").catch(() => null);
  assert.ok(module, "BidBuddy eligibility must be implemented");
  const contact = { stage: "fresh", status: "active", dialer_status: "active", total_calls: 0, company_id: "company-1" };
  assert.equal(module.isBidBuddyCallable(contact, new Set()), true);
  assert.equal(module.isBidBuddyCallable(contact, new Set(["company-1"])), false);
  assert.equal(module.isBidBuddyCallable({ ...contact, total_calls: 10 }, new Set()), false);
  assert.equal(module.isBidBuddyCallable({ ...contact, status: "inactive" }, new Set()), false);
  assert.equal(module.isBidBuddyCallable({ ...contact, tags: ["bidbuddy_identity_review"] }, new Set()), false);
});

test("Session category belongs to the calling session, not overlapping contact tags", async () => {
  const { useDialerStore } = await import("../stores/dialer-store");
  useDialerStore.getState().startSession([], undefined, "commercial_bid_buddy");
  assert.equal(useDialerStore.getState().sessionCategory, "commercial_bid_buddy");
  useDialerStore.getState().pauseSession();
  useDialerStore.getState().resumeSession();
  assert.equal(useDialerStore.getState().sessionCategory, "commercial_bid_buddy");
  useDialerStore.getState().endSession();
  assert.equal(useDialerStore.getState().sessionCategory, null);
  useDialerStore.getState().startSession([]);
  assert.equal(useDialerStore.getState().sessionCategory, null);
  useDialerStore.getState().endSession();
});

test("BidBuddy prioritizes commercial plumbing before other trades and residential", async () => {
  const module = await import("./commercial-bid-buddy").catch(() => null);
  assert.ok(module, "BidBuddy ordering must be implemented");
  const rows = [
    { id: "r", tags: ["bidbuddy_residential_plumbing"], company_name: "A" },
    { id: "o", tags: ["bidbuddy_other_commercial_trade"], company_name: "B" },
    { id: "p", tags: ["bidbuddy_commercial_plumbing"], company_name: "Z" },
  ];
  assert.deepEqual(rows.sort(module.compareBidBuddyContacts).map(c => c.id), ["p", "o", "r"]);
});

test("Missed BidBuddy queue honors the 45-day window and keeps converted prospects", async () => {
  const { filterRecentBidBuddyMisses, COMMERCIAL_BID_BUDDY_TAG } = await import("./commercial-bid-buddy");
  const now = new Date("2026-12-08T16:00:00Z");
  const base = { company_name: "ACME Mechanical LLC", company_id: "acme", status: "active", dialer_status: "converted", total_calls: 4, stage: "meeting_booked", tags: [COMMERCIAL_BID_BUDDY_TAG] };
  const contacts = ["boundary", "old", "future", "no-show-missing", "mislinked", "generic", "duplicate", "rebooked"].map(id => ({ id, ...base }));
  const event = (contact_id: string, scheduled_at: string, title = "ACME Mechanical × Evios") =>
    ({ contact_id, scheduled_at, title, company_id: "acme" });
  const rows = [
    event("boundary", "2026-10-24T16:00:00Z"),
    event("old", "2026-10-24T15:59:59Z"),
    event("future", "2026-12-08T16:00:01Z"),
    event("mislinked", "2026-12-01T17:00:00Z", "Kodiak Roofing x Evios"),
    event("generic", "2026-12-01T17:00:00Z", "Meeting with Robert Sigrist"),
    event("duplicate", "2026-12-01T17:00:00Z"),
    event("duplicate", "2026-12-02T17:00:00Z"),
    event("rebooked", "2026-12-02T17:00:00Z"),
  ];
  const mixedQueue = contacts.filter(c => c.id !== "rebooked");
  assert.deepEqual(filterRecentBidBuddyMisses(mixedQueue, rows, contacts, new Set(), now).map(c => c.id), ["boundary", "duplicate"]);
  assert.equal(mixedQueue.length, 7);
});

test("Missed BidBuddy queue verifies linked companies; trade keywords alone do not qualify", async () => {
  const { filterRecentBidBuddyMisses, COMMERCIAL_BID_BUDDY_TAG } = await import("./commercial-bid-buddy");
  const now = new Date("2026-12-08T16:00:00Z");
  const base = { company_name: "Acme HVAC", company_id: "acme", status: "active", dialer_status: "active", total_calls: 0, stage: "fresh" };
  const contacts = [
    { ...base, id: "known-coworker", tags: [] },
    { ...base, id: "unknown-trade", company_id: "unknown", company_name: "Unknown Plumbing", tags: [] },
    { ...base, id: "identity-review", tags: [COMMERCIAL_BID_BUDDY_TAG, "bidbuddy_identity_review"] },
    { ...base, id: "explicit", company_id: "new", company_name: "New Mechanical", tags: [] },
    { ...base, id: "paused-contact", dialer_status: "paused", tags: [COMMERCIAL_BID_BUDDY_TAG] },
    { ...base, id: "paused", company_id: "paused", company_name: "Paused HVAC", tags: [COMMERCIAL_BID_BUDDY_TAG] },
  ];
  const rows = contacts.map(c => ({
    contact_id: c.id, company_id: null, scheduled_at: "2026-12-01T18:00:00Z",
    title: `${c.company_name} x ${c.id === "explicit" ? "BidBuddy" : "Evios"}`,
  }));
  const tagged = [{ ...base, id: "known", tags: [COMMERCIAL_BID_BUDDY_TAG] }];
  assert.deepEqual(filterRecentBidBuddyMisses(contacts, rows, tagged, new Set(["paused"]), now).map(c => c.id), ["known-coworker", "explicit"]);
});

test("Missed BidBuddy tolerates a full company name shortened to an acronym suffix", async () => {
  const { filterRecentBidBuddyMisses, COMMERCIAL_BID_BUDDY_TAG } = await import("./commercial-bid-buddy");
  const now = new Date("2026-12-08T16:00:00Z");
  const contact = { id: "ats", company_name: "ATS Mechanical", company_id: "ats-company", status: "active", dialer_status: "converted", total_calls: 1, stage: "meeting_booked", tags: [COMMERCIAL_BID_BUDDY_TAG] };
  const rows = [{ contact_id: "ats", company_id: "ats-company", scheduled_at: "2026-12-01T18:00:00Z", title: "ATSM x Evios" }];
  assert.equal(filterRecentBidBuddyMisses([contact], rows, [contact], new Set(), now).length, 1);
});

test("Commercial BidBuddy puts stars first without dropping unstarred leads or changing their trade order", async () => {
  const { selectBidBuddyStars, compareBidBuddyContacts, isBidBuddyCallable } = await import("./commercial-bid-buddy");
  const base = { stage: "fresh", status: "active", dialer_status: "active", total_calls: 0, company_id: null, company_name: "Company" };
  const contacts = [
    { ...base, id: "unstarred-plumbing", is_aaa: false, tags: ["bidbuddy_commercial_plumbing"] },
    { ...base, id: "star-other", is_aaa: true, tags: ["bidbuddy_other_commercial_trade"] },
    { ...base, id: "star-paused", is_aaa: true, tags: ["bidbuddy_commercial_plumbing"], dialer_status: "paused" },
    { ...base, id: "unstarred-other", is_aaa: null, tags: ["bidbuddy_other_commercial_trade"] },
    { ...base, id: "star-plumbing", is_aaa: true, tags: ["bidbuddy_commercial_plumbing"] },
  ];
  const eligible = contacts.filter(c => isBidBuddyCallable(c, new Set()));
  const ordered = (starredOnly: boolean) =>
    [...selectBidBuddyStars(eligible, starredOnly)].sort(compareBidBuddyContacts).map(c => c.id);
  assert.deepEqual(ordered(false), ["star-plumbing", "star-other", "unstarred-plumbing", "unstarred-other"]);
  assert.deepEqual(ordered(true), ["star-plumbing", "star-other"]);
  assert.equal(eligible.length, 4);
  assert.equal(contacts.length, 5);
});
