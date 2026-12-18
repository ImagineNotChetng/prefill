// Run only against the disposable local staging instance.
import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const base = "http://127.0.0.1:19505";
const config = parseEnv(readFileSync(new URL("../.preview/stage/config/accounts.env", import.meta.url), "utf8"));
assert(["false", "0"].includes(config.REQUIRE_EMAIL_VERIFICATION), "Synthetic accounts require verification to be disabled");
assert(config.POLAR_WEBHOOK_SECRET, "Stage webhook secret is missing");
assert(config.POLAR_PRODUCT_MONTHLY && config.POLAR_PRODUCT_YEARLY, "Stage products are missing");

function syntheticBytes(length) {
  return randomBytes(length).toString("base64url");
}

async function request(path, { method = "GET", body, raw, headers = {}, cookie, status = 200 } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(body !== undefined || raw !== undefined ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    redirect: "manual",
    signal: AbortSignal.timeout(30_000),
  });
  assert.equal(response.status, status, `${method} ${path} status`);
  return {
    json: await response.json(),
    cookie: response.headers.getSetCookie().map((value) => value.split(";")[0]).find((value) => value.startsWith("prefill_session=")),
  };
}

async function signup() {
  const auth_key = syntheticBytes(32);
  const email = `stage-${randomUUID()}@example.org`;
  const result = await request("/notes/api/auth/signup", {
    method: "POST",
    status: 201,
    body: {
      email,
      auth_key,
      kdf: { salt: syntheticBytes(16), opslimit: 3, memlimit_kib: 65_536 },
      keys: {
        wrapped_account_key: syntheticBytes(72),
        recovery_wrapped_account_key: syntheticBytes(72),
        public_key: syntheticBytes(32),
        wrapped_private_key: syntheticBytes(72),
        recovery_auth_key: syntheticBytes(32),
      },
    },
  });
  assert(result.cookie, "Signup did not issue a session");
  assert.equal(result.json.user.email_verified, true);
  return { cookie: result.cookie, id: result.json.user.id, auth_key, email };
}

async function billing(cookie, app = "notes") {
  return (await request(`/${app}/api/billing`, { cookie })).json;
}

async function webhook(event, { delivery = randomUUID(), valid = true, status = 200 } = {}) {
  const raw = JSON.stringify(event);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", config.POLAR_WEBHOOK_SECRET)
    .update(`${delivery}.${timestamp}.${raw}`).digest("base64");
  return (await request("/notes/api/billing/webhook", {
    method: "POST", raw, status,
    headers: {
      "webhook-id": delivery,
      "webhook-timestamp": timestamp,
      "webhook-signature": `v1,${valid ? signature : randomBytes(32).toString("base64")}`,
    },
  })).json;
}

async function verifyBilling(account) {
  const { id, cookie } = account;
  const initial = await billing(cookie);
  assert.equal(initial.enabled, true);
  assert.equal(initial.current.plan_id, "free");
  const paidPlan = initial.plans.find((plan) => plan.id === "prefill");
  assert(paidPlan?.paid);

  const now = Date.now();
  const subscription = {
    id: randomUUID(),
    customer: { id: randomUUID(), external_id: id },
    metadata: { app_user_id: id },
    product_id: config.POLAR_PRODUCT_MONTHLY,
    status: "active",
    current_period_end: new Date(now + 30 * 86400_000).toISOString(),
    cancel_at_period_end: false,
  };
  const event = {
    type: "subscription.active",
    timestamp: new Date(now).toISOString(),
    data: subscription,
  };
  const invalid = await webhook(event, { valid: false, status: 400 });
  assert.equal(invalid.error, "invalid_signature");
  assert.equal((await billing(cookie)).current.plan_id, "free");

  const delivery = randomUUID();
  assert.equal((await webhook(event, { delivery })).ok, true);
  const current = (await billing(cookie, "tasks")).current;
  assert.equal(current.plan_id, "prefill");
  assert.equal(current.interval, "month");
  assert.equal(current.status, "active");
  assert.equal(current.subscribed, true);
  assert.equal(current.storage_limit_bytes, paidPlan.storage_limit_bytes);

  assert.equal((await webhook(event, { delivery })).ok, true);
  // A duplicate delivery ID must be ignored even if the payload would change the plan.
  const duplicate = {
    ...event,
    type: "subscription.updated",
    timestamp: new Date(now + 1000).toISOString(),
    data: { ...subscription, product_id: config.POLAR_PRODUCT_YEARLY },
  };
  assert.equal((await webhook(duplicate, { delivery })).ok, true);
  assert.equal((await billing(cookie)).current.interval, "month");
  assert.equal((await webhook(duplicate)).ok, true);
  assert.equal((await billing(cookie)).current.interval, "year");

  // Finish the simulated subscription without calling Polar's cancellation endpoint.
  assert.equal((await webhook({
    ...event,
    type: "subscription.revoked",
    timestamp: new Date(now + 2000).toISOString(),
    data: { ...subscription, status: "canceled" },
  })).ok, true);
  const revoked = (await billing(cookie)).current;
  assert.equal(revoked.plan_id, "free");
  assert.equal(revoked.subscribed, false);
  console.log("PASS invalid signature, signed activation, shared plan, duplicate delivery, interval update and revocation");
}

async function verifyTasks(account) {
  const { cookie } = account;
  const tasks = (path, options = {}) => request("/tasks/api" + path, { ...options, cookie });
  assert.equal((await tasks("/account/me")).json.user.id, account.id);
  const key = (await tasks("/push/key")).json.public_key;
  assert.equal(Buffer.from(key, "base64url").length, 65);
  assert.equal(Buffer.from(key, "base64url")[0], 4);
  assert.deepEqual((await tasks("/push/subscriptions")).json, []);

  // No real push endpoint is contacted. The worker check runs only after all synthetic subscriptions have been removed.
  // Register randomized, synthetic endpoint identifiers only, and always remove them.
  const endpoint = `https://fcm.googleapis.com/fcm/send/stage-${randomUUID()}`;
  const anotherEndpoint = `https://updates.push.services.mozilla.com/wpush/v2/stage-${randomUUID()}`;
  const record = randomUUID();
  const fireAt = Date.now() + 7 * 86400_000;
  const readReminders = async () => (await tasks("/reminders")).json;
  const readDevices = async () => (await tasks("/push/subscriptions")).json;
  try {
    await tasks("/reminders/" + randomUUID(), { method: "PUT", body: { fire_at: fireAt }, status: 404 });
    const created = (await tasks("/records/" + record, {
      method: "PUT", body: { base_version: 0, category: "task", ciphertext: syntheticBytes(64) },
    })).json;
    assert.equal(created.version, 1);
    assert.equal((await tasks("/reminders/" + record, {
      method: "PUT", body: { fire_at: fireAt },
    })).json.ok, true);
    assert.deepEqual(await readReminders(), [{ record_id: record, fire_at: fireAt }]);
    const moved = fireAt + 600_000;
    await tasks("/reminders/" + record, { method: "PUT", body: { fire_at: moved } });
    assert.deepEqual(await readReminders(), [{ record_id: record, fire_at: moved }]);

    const rejection = await tasks("/push/subscriptions", {
      method: "POST", status: 400, body: { endpoint: "https://example.invalid/test", label: "invalid" },
    });
    assert.equal(rejection.json.error, "bad_endpoint");
    await tasks("/push/subscriptions", { method: "POST", body: { endpoint, label: "Stage browser" } });
    const [device] = await readDevices();
    assert.equal(device.endpoint, endpoint);
    assert.equal(device.label, "Stage browser");
    assert.equal(device.paused, false);
    await tasks("/push/subscriptions/" + device.id, { method: "PATCH", body: { paused: true } });
    assert.equal((await readDevices())[0].paused, true);
    await tasks("/push/subscriptions", { method: "POST", body: { endpoint, label: "Renamed" } });
    const [renamed] = await readDevices();
    assert.equal(renamed.id, device.id);
    assert.equal(renamed.label, "Renamed");
    assert.equal(renamed.paused, true);
    // Paused-device test yields zero sends and cannot contact the synthetic endpoint.
    assert.equal((await tasks("/push/test", { method: "POST" })).json.sent, 0);
    await tasks("/push/subscriptions/" + device.id, { method: "PATCH", body: { paused: false } });
    assert.equal((await readDevices())[0].paused, false);
    await tasks("/push/subscriptions/" + device.id, { method: "DELETE" });
    assert.deepEqual(await readDevices(), []);
    await tasks("/push/subscriptions", { method: "POST", body: { endpoint: anotherEndpoint } });
    await tasks("/push/subscriptions?endpoint=" + encodeURIComponent(anotherEndpoint), { method: "DELETE" });
    assert.deepEqual(await readDevices(), []);

    await tasks("/reminders/" + record, { method: "PUT", body: { fire_at: null } });
    assert.deepEqual(await readReminders(), []);
    await tasks("/reminders/" + record, { method: "PUT", body: { fire_at: fireAt } });
    assert.deepEqual(await readDevices(), []);
    await tasks("/reminders/" + record, { method: "PUT", body: { fire_at: Date.now() + 1500 } });
    assert.equal((await readReminders()).length, 1);
    for (let n = 0; n < 19 && (await readReminders()).length; n++) {
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
    assert.deepEqual(await readReminders(), [], "Due reminder should be processed by the background worker");
    console.log("PASS due reminder consumed with no external recipients");
    await tasks("/reminders/" + record, { method: "PUT", body: { fire_at: fireAt } });
    await tasks("/records/" + record + "?base_version=1", { method: "DELETE" });
    assert.deepEqual(await readReminders(), []);
  } finally {
    // Clean up by endpoint even when an earlier assertion fails.
    for (const value of [endpoint, anotherEndpoint]) {
      await tasks("/push/subscriptions?endpoint=" + encodeURIComponent(value), { method: "DELETE" });
    }
    await tasks("/reminders/" + record, { method: "PUT", body: { fire_at: null } });
  }
  console.log("PASS Tasks reminder creation, reschedule, removal, record delete, VAPID key and push device lifecycle");
}

const account = await signup();
await verifyBilling(account);
await verifyTasks(account);
console.log("PASS staging API integration");
