"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const cloudSource = fs.readFileSync(path.join(root, "app-cloud.js"), "utf8");
const authSource = fs.readFileSync(path.join(root, "app-auth.js"), "utf8");
const coreSource = fs.readFileSync(path.join(root, "app-core.js"), "utf8");
const migrationSource = fs.readFileSync(path.join(root, "supabase/migrations/202610160001_private_tend_accounts.sql"), "utf8");
const staleRevisionMigrationSource = fs.readFileSync(path.join(root, "supabase/migrations/20261109164116_stale_revision_exceptions_p0001.sql"), "utf8");
const previewRecoveryMigrationSource = fs.readFileSync(path.join(root, "supabase/migrations/202611170001_preview_backup_recovery_archives.sql"), "utf8");

function storage() {
  const values = new Map();
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
    keys() { return Array.from(values.keys()); }
  };
}

function cloudHarness(sharedRows) {
  const localStorage = storage();
  const rows = sharedRows || new Map();
  let authUserId = "user-a";
  let holdNextRpc = false;
  let releaseHeldRpc;
  let nextRpcError = null;
  let nextRpcResponseErrorAfterCommit = null;
  let backupStatusOverride = null;
  const rpcCalls = [];
  const client = {
    from(table) {
      return {
        select() {
          return {
            eq(_column, requestedUserId) {
              return {
                async maybeSingle() {
                  if (table !== "tend_user_state" || requestedUserId !== authUserId) return { data: null, error: null };
                  return { data: rows.get(authUserId) || null, error: null };
                }
              };
            }
          };
        }
      };
    },
    async rpc(_name, args) {
      rpcCalls.push({ name: _name, args });
      const owner = authUserId;
      if (_name === "tend_list_account_backups") {
        const row = rows.get(owner);
        return {
          data: {
            status: backupStatusOverride || {
              state: row ? "ready" : "waiting",
              lastAttemptAt: null,
              lastSuccessAt: null,
              lastBoundaryAt: null,
              lastErrorCode: null,
              latestAccountRevision: row ? row.revision : null,
              latestSourceRevision: row ? row.revision : null,
              latestCaptureGapErrorCode: null,
              hasUnresolvedCaptureGap: false
            }
          },
          error: null
        };
      }
      if (holdNextRpc) {
        holdNextRpc = false;
        await new Promise(resolve => { releaseHeldRpc = resolve; });
      }
      if (_name === "tend_save_user_state" && nextRpcError) {
        const error = nextRpcError;
        nextRpcError = null;
        return { data: null, error };
      }
      const row = rows.get(owner);
      if (!row && args.p_expected_revision !== 0) return { data: null, error: { code: "P0001", message: "Stale revision; reload or resolve the device draft" } };
      if (row && row.revision !== args.p_expected_revision) return { data: null, error: { code: "P0001", message: "Stale revision; reload or resolve the device draft" } };
      const next = {
        state: JSON.parse(JSON.stringify(args.p_state)),
        schema_version: args.p_schema_version,
        revision: row ? row.revision + 1 : 1,
        updated_at: new Date().toISOString()
      };
      rows.set(owner, next);
      if (_name === "tend_save_user_state" && nextRpcResponseErrorAfterCommit) {
        const error = nextRpcResponseErrorAfterCommit;
        nextRpcResponseErrorAfterCommit = null;
        return { data: null, error };
      }
      return { data: [{ revision: next.revision, updated_at: next.updated_at }], error: null };
    }
  };
  const events = [];
  const listeners = {};
  const window = {
    TEND_CLOUD_MODE: true,
    TEND_SUPABASE_CONFIG: { url: "https://example.supabase.co", publishableKey: "public-key" },
    supabase: { createClient() { return client; } },
    localStorage,
    navigator: { onLine: true },
    addEventListener(name, handler) { listeners[name] = handler; },
    dispatchEvent(event) { events.push(event); },
    _tendDirty: false
  };
  function CustomEvent(type, options) { this.type = type; this.detail = options && options.detail; }
  const context = { window, localStorage, CustomEvent, setTimeout, clearTimeout, console };
  vm.createContext(context);
  vm.runInContext(cloudSource, context);
  return {
    cloud: window.TendCloudPersistence,
    calendarCacheKey() { return window.tendCalendarCacheKey(); },
    localStorage,
    rows,
    events,
    rpcCalls,
    setOnline(value) { window.navigator.onLine = value; },
    fire(name) { if (listeners[name]) listeners[name](); },
    setUser(id) { authUserId = id; },
    setNextRpcError(error) { nextRpcError = error; },
    setNextRpcResponseErrorAfterCommit(error) { nextRpcResponseErrorAfterCommit = error; },
    setBackupStatus(value) { backupStatusOverride = value; },
    pauseNextRpc() { holdNextRpc = true; return () => releaseHeldRpc(); }
  };
}

test("cloud mode starts with a private empty state and never reads or overwrites the legacy state key", () => {
  const localStorage = storage();
  const legacy = JSON.stringify({ people: [{ id: "old-person" }], rhythms: [{ id: "old-rhythm" }] });
  localStorage.setItem("tend:state", legacy);
  const window = { TEND_CLOUD_MODE: true, _tendDirty: false };
  const context = { window, localStorage, setTimeout, clearTimeout, console, Math, Date };
  vm.createContext(context);
  vm.runInContext(coreSource, context);
  assert.equal(context.S.people.length, 0);
  assert.equal(context.S.rhythms.length, 0);
  assert.equal(context.S.calendars.length, 0);
  context.save();
  assert.equal(localStorage.getItem("tend:state"), legacy);
});

test("account caches are user-scoped and RLS hides another user's row", async () => {
  const harness = cloudHarness();
  await harness.cloud.initializeState("user-a", { people: [{ id: "a" }], events: [] });
  harness.setUser("user-b");
  const result = await harness.cloud.fetchUserState("user-a");
  assert.equal(result.row, null);
  assert.equal(harness.localStorage.getItem(harness.cloud.cacheKey("user-a")) !== null, true);
  assert.equal(harness.localStorage.getItem(harness.cloud.cacheKey("user-b")), null);
});

test("calendar event caches are isolated by signed-in account", async () => {
  const harness = cloudHarness();
  await harness.cloud.initializeState("user-a", { events: [] });
  const accountAKey = harness.calendarCacheKey();
  harness.cloud.deactivate();
  harness.cloud.activate("user-b", { events: [] }, 0, false);
  assert.notEqual(accountAKey, harness.calendarCacheKey());
  assert.notEqual(harness.calendarCacheKey(), "tend:cal2");
});

test("an atomic stale-revision failure preserves the device draft and the newer cloud row", async () => {
  const harness = cloudHarness();
  await harness.cloud.initializeState("user-a", { people: [], marker: "initial" });
  harness.rows.set("user-a", {
    state: { people: [], marker: "from-device-one" },
    revision: 2,
    schema_version: 1,
    updated_at: new Date().toISOString()
  });
  const localDraft = { people: [], marker: "unsynced-device-two" };
  harness.cloud.activate("user-a", localDraft, 1, true);
  const callsBeforeStaleSave = harness.rpcCalls.filter(call => call.name === "tend_save_user_state").length;
  await harness.cloud.flush();
  assert.equal(harness.rpcCalls.filter(call => call.name === "tend_save_user_state").length, callsBeforeStaleSave + 1);
  harness.cloud.queue({ people: [], marker: "edited-after-conflict" });
  const cache = harness.cloud.readCache("user-a");
  assert.equal(harness.cloud.getStatus(), "Needs attention");
  assert.equal(cache.conflict.draft.marker, "edited-after-conflict");
  assert.equal(cache.conflict.cloudState.marker, "from-device-one");
  assert.equal(harness.rows.get("user-a").state.marker, "from-device-one");
});

test("an in-flight save cannot write one account's cache into a switched account", async () => {
    const harness = cloudHarness();
    harness.cloud.activate("user-a", { marker: "account-a" }, 0, true);
    const release = harness.pauseNextRpc();
    const saveA = harness.cloud.flush();
    await new Promise(resolve => setTimeout(resolve, 0));
    harness.setUser("user-b");
    harness.cloud.activate("user-b", { marker: "account-b" }, 0, true);
    release();
    await saveA;
    await new Promise(resolve => setTimeout(resolve, 15));
    const cacheA = harness.cloud.readCache("user-a");
    const cacheB = harness.cloud.readCache("user-b");
    assert.equal(cacheA.state.marker, "account-a");
    assert.equal(cacheB.state.marker, "account-b");
    assert.equal(harness.rows.get("user-b").state.marker, "account-b");
  });

  test("changes made during a cloud save are serialized without losing the newest draft", async () => {
    const harness = cloudHarness();
    await harness.cloud.initializeState("user-a", { marker: "initial" });
    harness.cloud.activate("user-a", { marker: "initial" }, 1, false);
    const release = harness.pauseNextRpc();
    harness.cloud.queue({ marker: "first edit" });
    const saving = harness.cloud.flush();
    await new Promise(resolve => setTimeout(resolve, 0));
    harness.cloud.queue({ marker: "newest edit" });
    release();
    await saving;
    await new Promise(resolve => setTimeout(resolve, 15));
    assert.equal(harness.rows.get("user-a").state.marker, "newest edit");
    assert.equal(harness.cloud.readCache("user-a").state.marker, "newest edit");
    assert.equal(harness.cloud.getStatus(), "Saved");
  });

  test("manual GitHub recovery holds account autosaves until its transfer finishes", async () => {
    const harness = cloudHarness();
    await harness.cloud.initializeState("user-a", { marker: "cloud snapshot" });
    harness.cloud.activate("user-a", { marker: "cloud snapshot" }, 1, false);
    const snapshot = await harness.cloud.beginLegacyTransfer();
    harness.cloud.queue({ marker: "newer account edit" });
    assert.equal(harness.rows.get("user-a").state.marker, "cloud snapshot");
    assert.equal(snapshot.marker, "cloud snapshot");
    harness.cloud.endLegacyTransfer();
    await new Promise(resolve => setTimeout(resolve, 15));
    assert.equal(harness.rows.get("user-a").state.marker, "newer account edit");
  });
  test("offline edits remain account-scoped and save with revision checks after reconnecting", async () => {
    const harness = cloudHarness();
    await harness.cloud.initializeState("user-a", { marker: "initial" });
    harness.cloud.activate("user-a", { marker: "initial" }, 1, false);
    harness.setOnline(false);
    harness.cloud.queue({ marker: "offline edit" });
    assert.equal(harness.cloud.getStatus(), "Offline");
    assert.equal(harness.cloud.readCache("user-a").state.marker, "offline edit");
    assert.equal(harness.cloud.getAccountSyncMessage(), "Changes are saved on this device. Account sync is pending.");
    harness.setOnline(true);
    harness.fire("online");
    await new Promise(resolve => setTimeout(resolve, 15));
    assert.equal(harness.rows.get("user-a").state.marker, "offline edit");
    assert.equal(harness.cloud.getStatus(), "Saved");
  });

  test("a failed account save is distinct from an outcome that could not be confirmed", async () => {
    const rejected = cloudHarness();
    rejected.setNextRpcError({ code: "42501", message: "permission denied" });
    rejected.cloud.activate("user-a", { marker: "synthetic draft" }, 0, true);
    await rejected.cloud.flush();
    assert.equal(rejected.cloud.getAccountSaveOutcome(), "rejected");
    assert.equal(rejected.cloud.getDeviceSaveOutcome(), "saved");
    assert.equal(rejected.cloud.hasPendingChanges(), true);
    assert.equal(rejected.cloud.getAccountSyncMessage(), "Changes are saved on this device. Account sync failed.");
    assert.equal(rejected.rows.has("user-a"), false);

    const uncertain = cloudHarness();
    uncertain.setNextRpcError({ message: "connection lost before confirmation" });
    uncertain.cloud.activate("user-a", { marker: "synthetic draft" }, 0, true);
    await uncertain.cloud.flush();
    assert.equal(uncertain.cloud.getAccountSaveOutcome(), "unknown");
    assert.equal(uncertain.cloud.getDeviceSaveOutcome(), "saved");
    assert.equal(uncertain.cloud.hasPendingChanges(), true);
    assert.equal(uncertain.cloud.getAccountSyncMessage(), "Changes are saved on this device. The account save could not be confirmed.");
    assert.equal(uncertain.rows.has("user-a"), false);
  });

  test("a lost save response followed by revision conflict confirms matching committed state without duplicating it", async () => {
    const harness = cloudHarness();
    await harness.cloud.initializeState("user-a", { marker: "before" });
    harness.setNextRpcResponseErrorAfterCommit({ message: "connection lost after commit" });
    harness.cloud.queue({ marker: "committed but response lost" });
    await harness.cloud.flush();
    assert.equal(harness.rows.get("user-a").revision, 2);
    assert.equal(harness.cloud.getAccountSaveOutcome(), "unknown");
    assert.equal(harness.cloud.hasPendingChanges(), true);

    await harness.cloud.flush();
    assert.equal(harness.rows.get("user-a").revision, 2);
    assert.equal(harness.rows.get("user-a").state.marker, "committed but response lost");
    assert.equal(harness.cloud.getAccountSaveOutcome(), "saved");
    assert.equal(harness.cloud.hasPendingChanges(), false);
    assert.equal(harness.cloud.isConflicted(), false);
    assert.equal(harness.cloud.getStatus(), "Saved");
    assert.equal(harness.cloud.readCache("user-a").revision, 2);
    assert.equal(harness.cloud.readCache("user-a").state.marker, "committed but response lost");
    assert.equal(harness.rpcCalls.filter(call => call.name === "tend_save_user_state").length, 3);
  });

  test("a confirmed account save stays saved when its backup capture fails", async () => {
    const firstDevice = cloudHarness();
    await firstDevice.cloud.initializeState("user-a", {
      people: [{ id: "synthetic-person" }],
      events: [],
      marker: "before"
    });
    firstDevice.setBackupStatus({
      state: "unavailable",
      lastAttemptAt: new Date().toISOString(),
      lastSuccessAt: new Date().toISOString(),
      lastBoundaryAt: null,
      lastErrorCode: "capacity-reached",
      latestAccountRevision: 2,
      latestSourceRevision: 1,
      latestCaptureGapErrorCode: "capacity-reached",
      hasUnresolvedCaptureGap: true
    });

    firstDevice.cloud.queue({
      people: [{ id: "synthetic-person" }],
      events: [{ id: "synthetic-event", rhythmId: "synthetic-rhythm" }],
      marker: "saved despite backup failure"
    });
    await firstDevice.cloud.flush();
    await new Promise(resolve => setTimeout(resolve, 10));

    assert.equal(firstDevice.rows.get("user-a").revision, 2);
    assert.equal(firstDevice.rows.get("user-a").state.marker, "saved despite backup failure");
    assert.equal(firstDevice.cloud.readCache("user-a").revision, 2);
    assert.equal(firstDevice.cloud.hasPendingChanges(), false);
    assert.equal(firstDevice.cloud.getStatus(), "Saved");
    assert.equal(firstDevice.cloud.getAccountSaveOutcome(), "saved");
    assert.equal(firstDevice.cloud.getDeviceSaveOutcome(), "saved");
    assert.equal(firstDevice.cloud.getAccountSyncMessage(), "Saved to your account.");
    assert.equal(firstDevice.cloud.getBackupProtection().state, "unprotected");
    assert.equal(firstDevice.cloud.getBackupProtection().reasonCode, "capacity-reached");

    const secondDevice = cloudHarness(firstDevice.rows);
    const latest = await secondDevice.cloud.fetchUserState("user-a");
    assert.equal(latest.row.revision, 2);
    assert.equal(latest.row.state.marker, "saved despite backup failure");
    secondDevice.cloud.activate("user-a", latest.row.state, latest.row.revision, false);
    assert.equal(secondDevice.cloud.readCache("user-a").revision, 2);

    const saveAttempts = firstDevice.rpcCalls.filter(call => call.name === "tend_save_user_state").length;
    await firstDevice.cloud.flush();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(firstDevice.rpcCalls.filter(call => call.name === "tend_save_user_state").length, saveAttempts);
  });

  test("a later successful capture restores protection without rewriting the account on reload", async () => {
    const firstDevice = cloudHarness();
    await firstDevice.cloud.initializeState("user-a", { marker: "before" });
    firstDevice.setBackupStatus({
      state: "unavailable",
      lastAttemptAt: null,
      lastSuccessAt: null,
      lastBoundaryAt: null,
      lastErrorCode: "capacity-reached",
      latestAccountRevision: 2,
      latestSourceRevision: 1,
      latestCaptureGapErrorCode: "capacity-reached",
      hasUnresolvedCaptureGap: true
    });
    firstDevice.cloud.queue({ marker: "saved while backup is unavailable" });
    await firstDevice.cloud.flush();
    await new Promise(resolve => setTimeout(resolve, 10));

    firstDevice.setBackupStatus({
      state: "ready",
      lastAttemptAt: null,
      lastSuccessAt: null,
      lastBoundaryAt: null,
      lastErrorCode: null,
      latestAccountRevision: 3,
      latestSourceRevision: 3,
      latestCaptureGapErrorCode: null,
      hasUnresolvedCaptureGap: false
    });
    firstDevice.cloud.queue({ marker: "protected later" });
    await firstDevice.cloud.flush();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(firstDevice.cloud.getBackupProtection().state, "protected");
    assert.equal(firstDevice.rows.get("user-a").revision, 3);

    const reloadedDevice = cloudHarness(firstDevice.rows);
    const latest = await reloadedDevice.cloud.fetchUserState("user-a");
    reloadedDevice.cloud.activate("user-a", latest.row.state, latest.row.revision, false);
    assert.equal(reloadedDevice.cloud.readCache("user-a").state.marker, "protected later");
    assert.equal(firstDevice.rpcCalls.filter(call => call.name === "tend_save_user_state").length, 3);
  });
test("an unrelated P0001 error is not treated as a save conflict", async () => {
  const harness = cloudHarness();
  harness.setNextRpcError({ code: "P0001", message: "Invalid state document" });
  harness.cloud.activate("user-a", { marker: "local draft" }, 0, true);

  await harness.cloud.flush();

  assert.equal(harness.cloud.getStatus(), "Needs attention");
  assert.equal(harness.events.some(event => event.type === "tend-cloud-conflict"), false);
  assert.equal(harness.rpcCalls.filter(call => call.name === "tend_save_user_state").length, 1);
  assert.equal(harness.rows.size, 0);
});

test("the compatibility guard preserves Classic device edits and stops unsafe retry loops", async () => {
  const harness = cloudHarness();
  await harness.cloud.initializeState("user-a", { marker: "server state" });
  const initialRevision = harness.rows.get("user-a").revision;
  harness.setNextRpcError({
    code: "22023",
    message: "TEND_COMPATIBILITY: a newer account envelope is already saved."
  });
  harness.cloud.queue({ marker: "local draft" });
  await harness.cloud.flush();

  assert.equal(harness.cloud.getStatus(), "Needs attention");
  assert.equal(harness.cloud.isCompatibilityRejected(), true);
  assert.match(harness.cloud.getAccountSyncMessage(), /cannot sync the account’s newer data/i);
  assert.match(harness.cloud.getAccountSyncMessage(), /remain in this device’s cache but were not synced/i);
  assert.match(harness.cloud.getAccountSyncMessage(), /Export your data before switching apps/i);
  assert.equal(harness.rows.get("user-a").revision, initialRevision);
  assert.equal(harness.rows.get("user-a").state.marker, "server state");
  assert.equal(harness.cloud.readCache("user-a").state.marker, "local draft");

  const attempts = harness.rpcCalls.filter(call => call.name === "tend_save_user_state").length;
  await harness.cloud.flush();
  harness.cloud.queue({ marker: "later local edit" });
  await harness.cloud.flush();
  harness.fire("online");

  assert.equal(harness.rpcCalls.filter(call => call.name === "tend_save_user_state").length, attempts);
  assert.equal(harness.cloud.readCache("user-a").state.marker, "later local edit");
});

test("exports and cloud saves strip legacy sync secrets without changing ordinary fields", async () => {
  const harness = cloudHarness();
  const state = {
    people: [{ id: "p", name: "Person" }],
    events: [{ id: "event", rhythmId: "rhythm", ts: 1234, completionNote: "Dinner together" }],
    syncToken: "legacy-sync-secret",
    githubToken: "old-github-secret",
    token: "generic-secret",
    settings: { color: "green" }
  };
  const clean = harness.cloud.sanitize(state);
  assert.deepEqual(JSON.parse(JSON.stringify(clean)), {
    people: [{ id: "p", name: "Person" }],
    events: [{ id: "event", rhythmId: "rhythm", ts: 1234, completionNote: "Dinner together" }],
    settings: { color: "green" }
  });
  await harness.cloud.initializeState("user-a", state);
  assert.equal(Object.hasOwn(harness.rows.get("user-a").state, "githubToken"), false);
  assert.equal(harness.rows.get("user-a").state.events[0].completionNote, "Dinner together");
});

test("auth UI supports email signup, login, recovery, reset, and logout with Supabase APIs", async () => {
  const handlers = {};
  const authCalls = [];
  let authListener;
  let profileSaveError = false;
  let hideProfileRepresentation = false;
  let authenticatedUserId = "user-a";
  let accountSyncMessage = "Saved to your account.";
  let accountSaveOutcome = "saved";
  let deviceSaveOutcome = "saved";
  let pendingChanges = false;
  let backupProtection = {
    state: "unprotected",
    reasonCode: "capacity-reached",
    latestAccountRevision: 7,
    latestSourceRevision: 6,
    hasUnresolvedCaptureGap: true
  };
  const copiedReports = [];
  const diagnosticReport = { textContent: "" };
  const profileRows = new Map([["user-a", { user_id: "user-a", display_name: "Person", created_at: "original-created-at" }]]);
  const user = { id: "user-a", email: "person@example.com", user_metadata: { display_name: "Person" } };
  let session = { user };
  const client = {
    auth: {
      onAuthStateChange(callback) { authListener = callback; },
      async getSession() { authCalls.push(["getSession"]); return { data: { session }, error: null }; },
      async signUp(args) { authCalls.push(["signUp", args]); return { data: { session: null }, error: null }; },
      async signInWithPassword(args) { authCalls.push(["signInWithPassword", args]); session = { user }; return { data: { session }, error: null }; },
      async resetPasswordForEmail(email, args) { authCalls.push(["resetPasswordForEmail", email, args]); return { data: {}, error: null }; },
      async updateUser(args) { authCalls.push(["updateUser", args]); return { data: { user }, error: null }; },
      async signOut() { authCalls.push(["signOut"]); session = null; return { error: null }; }
    },
    from(table) {
      return {
        select() {
          return { eq(column, id) {
            authCalls.push(["profileSelect", table, column, id]);
            return { async maybeSingle() {
              if (table !== "tend_profiles" || column !== "user_id" || id !== authenticatedUserId) return { data: null, error: null };
              return { data: profileRows.get(id) ? { display_name: profileRows.get(id).display_name } : null, error: null };
            } };
          } };
        },
        update(values) {
          authCalls.push(["profileUpdate", table, values]);
          return { eq(column, id) {
            authCalls.push(["profileUpdateOwner", column, id]);
            return { select() { return { async maybeSingle() {
              if (profileSaveError) return { data: null, error: { message: "Profile is unavailable" } };
              if (table !== "tend_profiles" || column !== "user_id" || id !== authenticatedUserId) return { data: null, error: null };
              const existing = profileRows.get(id);
              if (!existing) return { data: null, error: null };
              existing.display_name = values.display_name;
              return { data: hideProfileRepresentation ? null : { display_name: existing.display_name }, error: null };
            } }; } };
          } };
        },
        insert(values) {
          authCalls.push(["profileInsert", table, values]);
          return { select() { return { async maybeSingle() {
            if (table !== "tend_profiles" || values.user_id !== authenticatedUserId) return { data: null, error: { code: "42501", message: "new row violates row-level security policy" } };
            if (profileRows.has(values.user_id)) return { data: null, error: { code: "23505", message: "duplicate key" } };
            const saved = { user_id: values.user_id, display_name: values.display_name };
            profileRows.set(values.user_id, saved);
            return { data: hideProfileRepresentation ? null : { display_name: saved.display_name }, error: null };
          } }; } };
        }
      };
    }
  };
  const cloud = {
    client,
    enabled: true,
    async fetchUserState() { return { row: { state: { people: [], events: [], tasks: [], followups: [], prayers: [], ideas: [], echoes: [], keyDates: [], checklists: [], settings: {}, rhythms: [], categories: {}, faithConfig: {}, calendars: [], areas: {}, fitness: {} }, revision: 1 }, cache: null }; },
    readCache() { return null; },
    activate() { this.ready = true; },
    isReady() { return !!this.ready; },
    deactivate() { this.ready = false; },
    getStatus() { return "Saved"; },
    getConflictDraft() { return null; },
    cacheKey(id) { return "account:" + id; },
    sanitize(value) { return value; },
    clone(value) { return JSON.parse(JSON.stringify(value)); },
    async initializeState() { this.ready = true; },
    async replaceState() {},
    revision() { return 1; },
    isConflicted() { return false; },
    hasPendingChanges() { return pendingChanges; },
    getAccountSaveOutcome() { return accountSaveOutcome; },
    getDeviceSaveOutcome() { return deviceSaveOutcome; },
    getBackupProtection() { return backupProtection; },
    getAccountSyncMessage() { return accountSyncMessage; },
    keepCloudState() {},
    async fetchLatestState() { return null; }
  };
  const view = { innerHTML: "" };
  const authMessage = { textContent: "", className: "" };
  const body = { classList: { toggle() {} } };
  const document = {
    body,
    visibilityState: "hidden",
    querySelector() { return { hidden: false }; },
    getElementById(id) {
      if (id === "view") return view;
      if (id === "tendAuthMessage") return authMessage;
      if (id === "cloudBackupDiagnosticReport") return diagnosticReport;
      return null;
    },
    addEventListener(name, handler) {
      if (!handlers[name]) handlers[name] = [];
      handlers[name].push(handler);
    }
  };
  const window = {
    TEND_CLOUD_MODE: true,
    TEND_SUPABASE_CONFIG: { redirectUrl: "https://steveotto.github.io/tend/" },
    TendCloudPersistence: cloud,
    localStorage: storage(),
    location: { hostname: "steveotto.github.io", origin: "https://steveotto.github.io", pathname: "/tend/", hash: "" },
    navigator: {
      onLine: true,
      clipboard: {
        writeText(value) {
          copiedReports.push(value);
          return Promise.resolve();
        }
      }
    },
    addEventListener() {},
    dispatchEvent() {},
    confirm() { return true; },
    prompt() { return "person@example.com"; },
    setTimeout
  };
  function FormData(form) { return { get(name) { return form.values[name]; } }; }
  const context = {
    window, document, navigator: window.navigator, FormData, setTimeout, clearTimeout, console,
    S: {}, LS_STATE: "tend:state", tab: "today",
    ensureShape(value) { return value; },
    emptyAccountState() { return { people: [], events: [] }; },
    render() {},
    updateSyncDot() {},
    flash() {},
    esc(value) { return String(value); }
  };
  vm.createContext(context);
  vm.runInContext(authSource, context);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(cloud.ready, true, "an existing Supabase session should restore the private account before the app is shown");
  assert.equal(window.TendAuth.displayName(), "Person");
  assert.equal(authCalls.some(call => call[0] === "getSession"), true);
  const accountSettings = window.tendAccountSettingsHTML();
  assert.match(accountSettings, /Saved to your account\. Automatic backup couldn’t be completed\./);
  assert.match(accountSettings, /The backup capacity limit was reached\./);
  assert.match(accountSettings, /Recent changes may not be protected\./);
  assert.match(accountSettings, /Copy diagnostic report/);
  diagnosticReport.textContent = accountSettings.match(
    /<pre id="cloudBackupDiagnosticReport">([\s\S]*?)<\/pre>/
  )?.[1] || "";
  const copyButton = {
    hasAttribute(name) { return name === "data-backup-diagnostic-copy"; },
    getAttribute(name) { return name === "data-backup-diagnostic-copy" ? "" : null; },
    closest() { return this; }
  };
  for (const handler of handlers.click || []) handler({ target: copyButton, preventDefault() {} });
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(copiedReports.length, 1);
  const copiedReport = JSON.parse(copiedReports[0]);
  assert.deepEqual(copiedReport, {
    stage: "backup-capture",
    accountSave: "saved",
    deviceSave: "saved",
    backupProtection: "unprotected",
    reasonCode: "capacity-reached",
    latestAccountRevision: 7,
    latestSourceRevision: 6,
    hasUnresolvedCaptureGap: true
  });
  assert.equal(copiedReports[0].includes("person@example.com"), false);
  assert.equal(copiedReports[0].includes("Person"), false);

  pendingChanges = true;
  accountSaveOutcome = "pending";
  accountSyncMessage = "Changes are saved on this device. Account sync is pending.";
  backupProtection = { state: "unknown", reasonCode: "backup-status-unavailable" };
  assert.match(window.tendAccountSettingsHTML(), /Changes are saved on this device\. Account sync is pending\./);
  deviceSaveOutcome = "unknown";
  assert.match(window.tendAccountSettingsHTML(), /Local device persistence could not be confirmed/);
  assert.doesNotMatch(window.tendAccountSettingsHTML(), /Recent device changes are saved on this device/);
  pendingChanges = false;
  accountSaveOutcome = "unknown";
  accountSyncMessage = "Changes are saved on this device. The account save could not be confirmed.";
  assert.match(window.tendAccountSettingsHTML(), /The account save could not be confirmed; automatic backup protection for recent changes could not be confirmed/);
  assert.match(accountSyncMessage, /account save could not be confirmed/);
  accountSaveOutcome = "rejected";
  assert.match(window.tendAccountSettingsHTML(), /Account sync failed\. Recent changes are not protected by an automatic backup/);

  assert.equal(await window.TendAuth.updateDisplayName("  New display name  "), "New display name");
  assert.equal(window.TendAuth.displayName(), "New display name");
  assert.deepEqual(JSON.parse(JSON.stringify(authCalls.find(call => call[0] === "profileUpdate"))), [
    "profileUpdate", "tend_profiles", { display_name: "New display name" }
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(authCalls.find(call => call[0] === "profileUpdateOwner"))), ["profileUpdateOwner", "user_id", "user-a"]);
  assert.equal(profileRows.get("user-a").created_at, "original-created-at", "saving the name must preserve unrelated profile fields");
  await assert.rejects(window.TendAuth.updateDisplayName("   "), /Enter a username or display name/);
  profileRows.delete("user-a");
  assert.equal(await window.TendAuth.updateDisplayName("Created missing profile"), "Created missing profile");
  assert.equal(profileRows.get("user-a").display_name, "Created missing profile", "a missing legacy profile is created for the authenticated user");
  const persistedProfile = await client.from("tend_profiles").select("display_name").eq("user_id", "user-a").maybeSingle();
  assert.equal(persistedProfile.data.display_name, "Created missing profile", "the saved value remains available from the profile read path");
  hideProfileRepresentation = true;
  assert.equal(await window.TendAuth.updateDisplayName("Confirmed by read-back"), "Confirmed by read-back");
  assert.equal(window.TendAuth.displayName(), "Confirmed by read-back", "a representation-free response is confirmed by a user-scoped read");
  hideProfileRepresentation = false;
  profileSaveError = true;
  await assert.rejects(window.TendAuth.updateDisplayName("Unsaved name"), error => error.message === "Profile is unavailable");
  assert.equal(window.TendAuth.displayName(), "Confirmed by read-back", "a failed profile update must not change the displayed name");
  profileSaveError = false;
  profileRows.set("user-b", { user_id: "user-b", display_name: "Other account name" });
  authenticatedUserId = "user-b";
  await assert.rejects(window.TendAuth.updateDisplayName("Other account"), error => error.message === "new row violates row-level security policy");
  assert.equal(profileRows.get("user-b").display_name, "Other account name", "a user mismatch cannot modify another account's profile");
  assert.equal(profileRows.get("user-a").display_name, "Confirmed by read-back");
  const submit = async (id, values) => {
    const form = {
      id,
      values,
      isConnected: true,
      matches(selector) { return selector.includes("#" + id); },
      querySelector() { return { disabled: false, isConnected: true }; }
    };
    for (const handler of handlers.submit || []) await handler({ target: form, preventDefault() {} });
  };
  const click = async (attribute, value) => {
    const button = {
      hasAttribute(name) { return name === attribute; },
      getAttribute(name) { return name === attribute ? value : null; },
      closest() { return this; }
    };
    for (const handler of handlers.click || []) handler({ target: button, preventDefault() {} });
    await new Promise(resolve => setTimeout(resolve, 5));
  };
  await click("data-auth-mode", "signup");
  await submit("tendAuthForm", { displayName: "Person", email: "person@example.com", password: "long-password" });
  const signup = authCalls.find(call => call[0] === "signUp");
  assert.deepEqual(JSON.parse(JSON.stringify(signup[1].options.data)), { display_name: "Person" });
  assert.equal(signup[1].options.emailRedirectTo, "https://steveotto.github.io/tend/");

  await click("data-auth-mode", "signin");
  await submit("tendAuthForm", { email: "person@example.com", password: "long-password" });
  assert.deepEqual(JSON.parse(JSON.stringify(authCalls.find(call => call[0] === "signInWithPassword").slice(1))), [{ email: "person@example.com", password: "long-password" }]);

  await click("data-auth-forgot");
  await submit("tendResetRequestForm", { email: "person@example.com" });
  assert.deepEqual(JSON.parse(JSON.stringify(authCalls.find(call => call[0] === "resetPasswordForEmail").slice(1))), ["person@example.com", { redirectTo: "https://steveotto.github.io/tend/" }]);
  authListener("PASSWORD_RECOVERY", { user });
  await new Promise(resolve => setTimeout(resolve, 5));
  await submit("tendPasswordResetForm", { password: "new-long-password" });
  assert.deepEqual(JSON.parse(JSON.stringify(authCalls.find(call => call[0] === "updateUser" && call[1].password).slice(1))), [{ password: "new-long-password" }]);
  await click("data-account-sign-out");
  assert.equal(authCalls.some(call => call[0] === "signOut"), true);
});

test("migration grants and RLS policies enforce ownership and revision-checked writes", () => {
  assert.match(migrationSource, /enable row level security/i);
  assert.match(migrationSource, /using \(user_id = \(select auth\.uid\(\)\)\)/i);
  assert.match(migrationSource, /with check \(user_id = \(select auth\.uid\(\)\)\)/i);
  assert.match(migrationSource, /revoke all on table public\.tend_user_state from public, anon, authenticated/i);
  assert.match(migrationSource, /grant execute on function public\.tend_save_user_state\(jsonb, bigint, integer\) to authenticated/i);
  assert.match(migrationSource, /current_state\.revision = p_expected_revision/i);
  assert.match(migrationSource, /errcode = '40001'/i);
  assert.match(staleRevisionMigrationSource, /function public\.tend_save_user_state\(\s*p_state jsonb,\s*p_expected_revision bigint,\s*p_schema_version integer\s*\)/i);
  assert.match(staleRevisionMigrationSource, /function public\.tend_save_preview_backup\(\s*p_document jsonb,\s*p_expected_revision bigint,\s*p_schema_version integer\s*\)/i);
  assert.match(staleRevisionMigrationSource, /Stale revision; reload or resolve the device draft' using errcode = 'P0001'/i);
  assert.match(staleRevisionMigrationSource, /Stale Preview backup revision' using errcode = 'P0001'/i);
  assert.doesNotMatch(staleRevisionMigrationSource, /40001/);
  assert.match(staleRevisionMigrationSource, /current_state\.revision = p_expected_revision/i);
  assert.match(staleRevisionMigrationSource, /current_backup\.revision = p_expected_revision/i);
  const profileMigration = fs.readFileSync(path.join(root, "supabase/migrations/202610160002_profile_upsert.sql"), "utf8");
  assert.match(profileMigration, /on public\.tend_profiles for insert to authenticated/i);
  assert.match(profileMigration, /with check \(user_id = \(select auth\.uid\(\)\)\)/i);
  assert.match(profileMigration, /grant insert \(user_id, display_name\) on table public\.tend_profiles to authenticated/i);
  const permissionMigration = fs.readFileSync(path.join(root, "supabase/migrations/202610160003_profile_permissions.sql"), "utf8");
  assert.match(permissionMigration, /drop policy if exists "Users read their own profile"/i);
  assert.match(permissionMigration, /on public\.tend_profiles for select to authenticated[\s\S]*using \(user_id = \(select auth\.uid\(\)\)\)/i);
  assert.match(permissionMigration, /on public\.tend_profiles for update to authenticated[\s\S]*using \(user_id = \(select auth\.uid\(\)\)\)[\s\S]*with check \(user_id = \(select auth\.uid\(\)\)\)/i);
  assert.match(permissionMigration, /revoke all on table public\.tend_profiles from public, anon, authenticated/i);
  assert.match(permissionMigration, /grant select \(user_id, display_name\) on table public\.tend_profiles to authenticated/i);
  assert.match(permissionMigration, /grant update \(display_name\) on table public\.tend_profiles to authenticated/i);
  assert.match(permissionMigration, /grant insert \(user_id, display_name\) on table public\.tend_profiles to authenticated/i);
});

test("Preview account recovery archives are append-only, account-scoped, and revision-checked", () => {
  assert.match(previewRecoveryMigrationSource, /create table if not exists public\.tend_preview_backup_recoveries/i);
  assert.match(previewRecoveryMigrationSource, /primary key \(user_id, source_revision\)/i);
  assert.match(previewRecoveryMigrationSource, /enable row level security/i);
  assert.match(previewRecoveryMigrationSource, /using \(user_id = \(select auth\.uid\(\)\)\)/i);
  assert.match(previewRecoveryMigrationSource, /revoke all on table public\.tend_preview_backup_recoveries from public, anon, authenticated/i);
  assert.match(previewRecoveryMigrationSource, /function public\.tend_preserve_preview_backup\(\s*p_expected_revision bigint\s*\)[\s\S]*for update/i);
  assert.match(previewRecoveryMigrationSource, /Stale Preview backup revision' using errcode = 'P0001'/i);
  assert.match(previewRecoveryMigrationSource, /on conflict \(user_id, source_revision\) do nothing/i);
  assert.match(previewRecoveryMigrationSource, /v_archived_document is distinct from v_document/i);
  assert.match(previewRecoveryMigrationSource, /grant execute on function public\.tend_preserve_preview_backup\(bigint\) to authenticated/i);
  assert.match(previewRecoveryMigrationSource, /grant execute on function public\.tend_read_preview_backup_recovery\(bigint\) to authenticated/i);
  assert.doesNotMatch(previewRecoveryMigrationSource, /grant (?:insert|update|delete|all) on table public\.tend_preview_backup_recoveries/i);
});
