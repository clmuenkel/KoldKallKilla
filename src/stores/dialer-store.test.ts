import { test } from "node:test";
import assert from "node:assert/strict";
import { useDialerStore } from "./dialer-store";
import type { Contact } from "../types/database";

test("pruning called contacts preserves session history and original positions", () => {
  const contacts = ["a", "b", "c"].map(id => ({ id, first_name: id } as Contact));
  const store = useDialerStore;
  store.getState().startSession(contacts, "session-1", "real_money_getters");
  store.getState().nextContact();
  store.getState().pruneQueue(c => c.id === "a");
  assert.deepEqual(store.getState().queue.map(c => c.id), ["b", "c"]);
  assert.equal(store.getState().currentContact?.id, "b");
  assert.equal(store.getState().sessionContacts.findIndex(c => c.id === "b") + 1, 2);
  store.getState().nextContact();
  store.getState().pruneQueue(c => c.id === "b");
  assert.equal(store.getState().sessionContacts.length, 3);
  assert.deepEqual(store.getState().sessionContacts.filter(c => new Set(["a", "b"]).has(c.id)).map(c => c.id), ["a", "b"]);
  assert.equal(store.getState().currentContact?.id, "c");
  store.getState().replaceSessionWithNew("session-2");
  assert.deepEqual(store.getState().sessionContacts.map(c => c.id), ["c"]);
  store.getState().endSession();
  assert.equal(store.getState().sessionContacts.length, 0);
});
