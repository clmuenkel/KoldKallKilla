import assert from "node:assert/strict";
import { test } from "node:test";
import { createClient } from "./client";

test("the proxied Contacts request uses the session saved by server-side login", async (t) => {
  const contact = { id: "contact-1" };
  const session = {
    access_token: "test-session-token",
    refresh_token: "test-refresh-token",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: "user-1" },
  };
  const document = {
    cookie: "sb-test-project-auth-token=base64-" +
      Buffer.from(JSON.stringify(session)).toString("base64url"),
    visibilityState: "hidden",
  };
  const broadcastChannel = Object.getOwnPropertyDescriptor(globalThis, "BroadcastChannel")!;
  Object.defineProperties(globalThis, {
    document: { value: document, configurable: true },
    window: {
      value: {
        document,
        location: new URL("https://crm.example.com/contacts"),
        addEventListener() {},
      },
      configurable: true,
    },
    BroadcastChannel: { value: undefined, configurable: true },
  });
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: "https://test-project.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
  };
  const originalEnv = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "document");
    Object.defineProperty(globalThis, "BroadcastChannel", broadcastChannel);
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  t.mock.method(globalThis, "fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.origin + url.pathname, "https://crm.example.com/supabase-proxy/rest/v1/contacts");
    const bearer = new Headers(init?.headers).get("Authorization");
    return Promise.resolve(Response.json(bearer === "Bearer test-session-token" ? [contact] : []));
  });

  const { data, error } = await createClient().from("contacts").select("id");
  assert.equal(error, null);
  assert.deepEqual(data, [contact]);
});
