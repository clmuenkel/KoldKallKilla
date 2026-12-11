import test from "node:test";
import assert from "node:assert/strict";
import { isGhlPoolMember, REAL_MONEY_GETTERS_TAG, GHL_HOME_SERVICES_TAG, MONEY_MAKERS_GHL_TAG, GHL_REVIEWED_TAG, isGhlCallable, compareGhlContacts, loadAllGhlContacts } from "./ghl-home-services";

const lead = { id: "one", tags: [GHL_HOME_SERVICES_TAG], company_name: "Acme", company_id: "acme", stage: "fresh", status: "active", dialer_status: "active", total_calls: 0, phone: "5551234567", mobile: null };
const now = new Date("2026-12-09T12:00:00");
test("expanded tagged prospects are included without inferring residential fit or requiring an owner title", () => {
  assert.equal(isGhlCallable(lead, new Set(), now), true);
  assert.equal(isGhlCallable({ ...lead, tags: [] }, new Set(), now), false);
});
test("eligibility preserves restrictions, future callbacks, phone requirement and call-attempt limit", () => {
  for (const patch of [
    { dialer_status: "paused" }, { dialer_status: "converted" }, { dialer_status: "exhausted" },
    { status: "inactive" }, { stage: "won" }, { stage: "lost" }, { total_calls: 10 },
    { phone: " " }, { next_call_date: "2026-12-10" }, { next_follow_up: "2026-12-10T00:00:00Z" },
    { dialer_pause_reason_code: "do_not_call" }, { dialer_paused_until: "2027-01-01" },
  ]) assert.equal(isGhlCallable({ ...lead, ...patch }, new Set(), now), false, JSON.stringify(patch));
  assert.equal(isGhlCallable(lead, new Set(["acme"]), now), false);
  assert.equal(isGhlCallable({ ...lead, next_call_date: "2026-12-09", next_follow_up: "2026-12-08T00:00:00Z" }, new Set(), now), true);
});
test("reviewed contacts precede stars while retaining the broader list", () => {
  const reviewed = { ...lead, id: "reviewed", tags: [GHL_HOME_SERVICES_TAG, MONEY_MAKERS_GHL_TAG, GHL_REVIEWED_TAG] };
  const star = { ...lead, id: "star", is_aaa: true };
  assert.deepEqual([lead, star, reviewed].sort(compareGhlContacts).map(c => c.id), ["reviewed", "star", "one"]);
});
test("loads the entire 2107-record list and rejects partial results on page failure", async () => {
  const records = Array.from({ length: 2107 }, (_, id) => id);
  const ranges: number[][] = [];
  assert.deepEqual(await loadAllGhlContacts(async (from, to) => {
    ranges.push([from, to]); return records.slice(from, to + 1);
  }), records);
  assert.deepEqual(ranges, [[0, 999], [1000, 1999], [2000, 2999]]);
  await assert.rejects(loadAllGhlContacts(async from => {
    if (from) throw new Error("page failed");
    return records.slice(0, 1000);
  }), /page failed/);
});

 test("Money Makers is a separate category and retains CRM pauses while source flags remain metadata", () => {
  const money = { ...lead, tags: [MONEY_MAKERS_GHL_TAG, "apollo_dnc_flagged"] };
  assert.equal(isGhlCallable(money, new Set(), now, MONEY_MAKERS_GHL_TAG), true);
  assert.equal(isGhlCallable(money, new Set(), now), false);
  assert.equal(isGhlCallable(lead, new Set(), now, MONEY_MAKERS_GHL_TAG), false);
  assert.equal(isGhlCallable({ ...money, dialer_pause_reason_code: "do_not_call" }, new Set(), now, MONEY_MAKERS_GHL_TAG), false);
  assert.equal(isGhlCallable(money, new Set(["acme"]), now, MONEY_MAKERS_GHL_TAG), false);
});

test("REAL MONEY ignores scheduled dates while retaining status restrictions", () => {
  const called = { ...lead, tags: [REAL_MONEY_GETTERS_TAG], total_calls: 1, next_call_date: "2026-12-11" };
  assert.equal(isGhlPoolMember(called, new Set(), REAL_MONEY_GETTERS_TAG), true);
  assert.equal(isGhlCallable({ ...called, next_follow_up: "2027-01-01T00:00:00Z" }, new Set(), now, REAL_MONEY_GETTERS_TAG), true);
  for (const patch of [{ dialer_status: "converted" }, { dialer_status: "paused" }, { stage: "won" }, { stage: "lost" }, { total_calls: 10 }]) {
    assert.equal(isGhlPoolMember({ ...called, ...patch }, new Set(), REAL_MONEY_GETTERS_TAG), false);
  }
});
