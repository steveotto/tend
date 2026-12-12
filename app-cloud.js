"use strict";
window.TendCloudPersistence = (function () {
  var config = window.TEND_SUPABASE_CONFIG || {};
  var enabled = !!window.TEND_CLOUD_MODE;
  var client = enabled && window.supabase
    ? window.supabase.createClient(config.url, config.publishableKey, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        persistSession: true,
        storage: window.localStorage,
        storageKey: "tend:supabase-auth"
      }
    })
    : null;
  var activeUserId = null;
  var revision = 0;
  var active = false;
  var pending = false;
  var conflicted = false;
  var legacyTransfer = false;
  var generation = 0;
  var activationEpoch = 0;
  var status = "Loading";
  var timer = null;
  var inFlight = null;
  var conflictDraft = null;
  var workingState = null;
  var accountSaveOutcome = "unknown";
  var compatibilityRejected = false;
  var deviceSaveOutcome = "not-attempted";
  var backupProtection = { state: "unknown", reasonCode: null, latestAccountRevision: null, latestSourceRevision: null, hasUnresolvedCaptureGap: false };
  var backupStatusRequest = 0;

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }
  function cacheKey(userId) {
    return "tend:account-cache:" + encodeURIComponent(userId);
  }
  window.tendCalendarCacheKey = function () {
    if (!enabled) return "tend:cal2";
    return "tend:cal2:" + encodeURIComponent(activeUserId || "unassigned");
  };
  window.clearTendCalendarCache = function () {
    window.localStorage.removeItem(window.tendCalendarCacheKey());
  };
  function sanitize(value) {
    if (Array.isArray(value)) return value.map(sanitize);
    if (!value || typeof value !== "object") return value;
    var output = {};
    Object.keys(value).forEach(function (key) {
      if (/^(?:token|sync.?token|gh.?token|github.?token|github.?pat|github.?access.?token|personal.?access.?token|access_token|refresh_token|service_role|service_role_key|secret_key)$/i.test(key)) return;
      output[key] = sanitize(value[key]);
    });
    return output;
  }
  function canonicalJson(value) {
    if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
    if (value && typeof value === "object") {
      return "{" + Object.keys(value).sort().map(function (key) {
        return JSON.stringify(key) + ":" + canonicalJson(value[key]);
      }).join(",") + "}";
    }
    return JSON.stringify(value);
  }
  function sameState(left, right) {
    return canonicalJson(JSON.parse(JSON.stringify(sanitize(left))))
      === canonicalJson(JSON.parse(JSON.stringify(sanitize(right))));
  }
  function readCache(userId) {
    var raw;
    try {
      raw = window.localStorage.getItem(cacheKey(userId));
    } catch (error) {
      return { userId: userId, corrupt: true, error: error.message };
    }
    if (!raw) return null;
    try {
      var value = JSON.parse(raw);
      if (!value || value.userId !== userId || !value.state || typeof value.state !== "object") throw new Error("Invalid account cache");
      return value;
    } catch (error) {
      return { userId: userId, corrupt: true, error: error.message };
    }
  }
  function writeCache(extra) {
    if (!activeUserId) return false;
    var previous = readCache(activeUserId);
    if (previous && previous.corrupt) {
      try {
        var broken = window.localStorage.getItem(cacheKey(activeUserId));
        if (broken) window.localStorage.setItem("tend:recovery-cache:" + encodeURIComponent(activeUserId), broken);
      } catch (error) {
        console.error("Tend could not preserve the previous device cache", error);
        return false;
      }
    }
    var record = Object.assign({}, previous && !previous.corrupt ? previous : {}, {
      userId: activeUserId,
      revision: revision,
      schemaVersion: 1,
      pending: pending,
      state: extra && extra.state ? sanitize(extra.state) : (previous && !previous.corrupt ? previous.state : null)
    }, extra || {});
    if (!record.state) return false;
    try {
      window.localStorage.setItem(cacheKey(activeUserId), JSON.stringify(sanitize(record)));
      return true;
    } catch (error) {
      console.error("Tend could not save the local account cache", error);
      return false;
    }
  }
  function emitStatus(next) {
    status = next;
    window.dispatchEvent(new CustomEvent("tend-cloud-status", { detail: { status: status } }));
  }
  function emitBackupProtection() {
    window.dispatchEvent(new CustomEvent("tend-cloud-backup-status", { detail: backupProtection }));
  }
  function refreshBackupProtection() {
    if (!active || !activeUserId || !client) return Promise.resolve();
    var userId = activeUserId;
    var userEpoch = activationEpoch;
    var requestId = ++backupStatusRequest;
    return client.rpc("tend_list_account_backups", {}).then(function (result) {
      if (!active || activeUserId !== userId || activationEpoch !== userEpoch || requestId !== backupStatusRequest) return;
      if (result.error) throw result.error;
      var value = result.data && result.data.status;
      var accountRevision = value && Number.isSafeInteger(value.latestAccountRevision) && value.latestAccountRevision >= 0
        ? value.latestAccountRevision
        : null;
      var sourceRevision = value && Number.isSafeInteger(value.latestSourceRevision) && value.latestSourceRevision >= 0
        ? value.latestSourceRevision
        : null;
      if (!value || accountRevision === null
        || !(value.latestSourceRevision === null || sourceRevision !== null)
        || typeof value.hasUnresolvedCaptureGap !== "boolean"
        || !(value.latestCaptureGapErrorCode === null || typeof value.latestCaptureGapErrorCode === "string")
        || !(value.lastErrorCode === null || typeof value.lastErrorCode === "string")) {
        backupProtection = {
          state: "unknown",
          reasonCode: "backup-status-response-invalid",
          latestAccountRevision: accountRevision,
          latestSourceRevision: sourceRevision,
          hasUnresolvedCaptureGap: false
        };
        emitBackupProtection();
        return;
      }
      var protectedRevision = accountRevision > 0
        && sourceRevision !== null
        && sourceRevision >= accountRevision
        && !value.hasUnresolvedCaptureGap;
      backupProtection = {
        state: protectedRevision ? "protected" : "unprotected",
        reasonCode: value.latestCaptureGapErrorCode || value.lastErrorCode || (protectedRevision ? null : "backup-revision-not-captured"),
        latestAccountRevision: accountRevision,
        latestSourceRevision: sourceRevision,
        hasUnresolvedCaptureGap: value.hasUnresolvedCaptureGap
      };
      emitBackupProtection();
    }).catch(function (error) {
      if (!active || activeUserId !== userId || activationEpoch !== userEpoch || requestId !== backupStatusRequest) return;
      var code = error && typeof error.code === "string" && /^[A-Za-z0-9._-]{1,64}$/.test(error.code)
        ? error.code
        : "backup-status-unavailable";
      backupProtection = {
        state: "unknown",
        reasonCode: code,
        latestAccountRevision: null,
        latestSourceRevision: null,
        hasUnresolvedCaptureGap: false
      };
      emitBackupProtection();
    });
  }
  function accountSyncMessage() {
    if (compatibilityRejected) {
      return deviceSaveOutcome === "saved"
        ? "This Classic version cannot sync the account’s newer data. Your changes remain in this device’s cache but were not synced. Export your data before switching apps, and keep this browser data until you verify the copy."
        : "This Classic version cannot sync the account’s newer data, and local persistence could not be confirmed. Export your data if available, and do not sign out or clear site data until you have a verified copy.";
    }
    if (accountSaveOutcome === "saved") {
      return deviceSaveOutcome === "saved"
        ? "Saved to your account."
        : "Saved to your account. Local device persistence could not be confirmed.";
    }
    if (status === "Offline" || status === "Saving" || accountSaveOutcome === "pending") {
      return deviceSaveOutcome === "saved"
        ? "Changes are saved on this device. Account sync is pending."
        : "Account sync is pending; local persistence could not be confirmed.";
    }
    if (accountSaveOutcome === "rejected") {
      return deviceSaveOutcome === "saved"
        ? "Changes are saved on this device. Account sync failed."
        : "The account save failed; local persistence could not be confirmed.";
    }
    if (accountSaveOutcome === "unknown") {
      return deviceSaveOutcome === "saved"
        ? "Changes are saved on this device. The account save could not be confirmed."
        : "The account save could not be confirmed; local persistence could not be confirmed.";
    }
    return "Account save status is unknown.";
  }
  function isOnline() {
    return !window.navigator || window.navigator.onLine !== false;
  }
  function isConflictError(error) {
    if (!error) return false;
    if (error.code === "40001") return true;
    if (error.code === "P0001") {
      return error.message === "Stale revision; reload or resolve the device draft";
    }
    return /revision conflict|stale revision/i.test(error.message || "");
  }
  function isCompatibilityError(error) {
    return !!error && typeof error.message === "string"
      && error.message.indexOf("TEND_COMPATIBILITY:") === 0;
  }
  async function fetchUserState(userId) {
    if (!client) throw new Error("Supabase is not configured.");
    var result = await client.from("tend_user_state")
      .select("state,schema_version,revision,updated_at")
      .eq("user_id", userId)
      .maybeSingle();
    if (result.error) throw result.error;
    if (result.data && (!result.data.state || typeof result.data.state !== "object" || Array.isArray(result.data.state))) {
      throw new Error("The cloud account data is invalid. No local data was changed.");
    }
    return { row: result.data || null, cache: readCache(userId) };
  }
  async function fetchLatestState(userId) {
    var result = await client.from("tend_user_state")
      .select("state,schema_version,revision,updated_at")
      .eq("user_id", userId)
      .maybeSingle();
    if (result.error) throw result.error;
    return result.data || null;
  }
  async function writeState(userId, state, expectedRevision) {
    var result = await client.rpc("tend_save_user_state", {
      p_state: sanitize(state),
      p_expected_revision: expectedRevision,
      p_schema_version: 1
    });
    if (result.error) throw result.error;
    var row = Array.isArray(result.data) ? result.data[0] : result.data;
    if (!row || !Number.isInteger(Number(row.revision))) throw new Error("The cloud save returned no new revision.");
    return { revision: Number(row.revision), updatedAt: row.updated_at };
  }
  function activate(userId, state, serverRevision, hasPendingChanges) {
    activationEpoch++;
    activeUserId = userId;
    revision = Number(serverRevision) || 0;
    active = true;
    pending = !!hasPendingChanges;
    conflicted = false;
    conflictDraft = null;
    generation++;
    workingState = sanitize(state);
    window._tendDirty = pending;
    var cached = writeCache({ state: state, revision: revision, pending: pending, conflict: null });
    accountSaveOutcome = pending ? "pending" : "saved";
    compatibilityRejected = false;
    deviceSaveOutcome = cached ? "saved" : "unknown";
    backupProtection = { state: "unknown", reasonCode: null, latestAccountRevision: null, latestSourceRevision: null, hasUnresolvedCaptureGap: false };
    emitStatus(!cached ? "Needs attention" : pending ? (isOnline() ? "Saving" : "Offline") : (isOnline() ? "Saved" : "Offline"));
    emitBackupProtection();
    refreshBackupProtection();
    if (pending && isOnline()) scheduleFlush(0);
  }
  function scheduleFlush(delay) {
    clearTimeout(timer);
    timer = setTimeout(flush, delay);
  }
  function queue(state) {
    if (!active || !activeUserId) return;
    if (conflicted) {
      var cachedConflict = readCache(activeUserId);
      var cloudState = cachedConflict && cachedConflict.conflict && cachedConflict.conflict.cloudState;
      conflictDraft = sanitize(state);
      workingState = conflictDraft;
      window._tendDirty = false;
      writeCache({
        state: cloudState || (cachedConflict && cachedConflict.state),
        pending: false,
        conflict: { draft: conflictDraft, cloudState: cloudState || null, revision: cachedConflict && cachedConflict.revision, cloudRevision: revision }
      });
      emitStatus("Needs attention");
      return;
    }
    generation++;
    pending = true;
    workingState = sanitize(state);
    window._tendDirty = true;
    var cached = writeCache({ state: state, pending: true });
    accountSaveOutcome = "pending";
    deviceSaveOutcome = cached ? "saved" : "unknown";
    if (!isOnline()) {
      emitStatus(cached ? "Offline" : "Needs attention");
      return;
    }
    if (compatibilityRejected) {
      emitStatus("Needs attention");
      return;
    }
    emitStatus(cached ? "Saving" : "Needs attention");
    if (!legacyTransfer) scheduleFlush(850);
  }
  async function flush() {
    if (inFlight) return inFlight;
    if (!active || !pending || conflicted || compatibilityRejected || legacyTransfer || !isOnline()) {
      if (active && pending && !isOnline()) emitStatus("Offline");
      return;
    }
    var flushEpoch = activationEpoch;
    inFlight = (async function () {
      while (active && pending && !conflicted && isOnline()) {
        var saveUserId = activeUserId;
        var saveEpoch = activationEpoch;
        var saveGeneration = generation;
        var expectedRevision = revision;
        var cached = readCache(saveUserId);
        if ((!cached || cached.corrupt || !cached.state) && workingState) {
          cached = { state: workingState, revision: revision };
        }
        if (!cached || cached.corrupt || !cached.state) {
          emitStatus("Needs attention");
          return;
        }
        try {
          var saved = await writeState(saveUserId, cached.state, expectedRevision);
          if (!active || activeUserId !== saveUserId || activationEpoch !== saveEpoch) return;
          revision = saved.revision;
          var stillCurrent = generation === saveGeneration;
          if (stillCurrent) {
            pending = false;
            workingState = sanitize(cached.state);
            window._tendDirty = false;
          }
          deviceSaveOutcome = writeCache(stillCurrent
            ? { state: cached.state, revision: revision, pending: false, conflict: null }
            : { revision: revision, pending: true, conflict: null })
            ? "saved"
            : "unknown";
          accountSaveOutcome = stillCurrent ? "saved" : "pending";
          compatibilityRejected = false;
          emitStatus(pending ? "Saving" : "Saved");
          refreshBackupProtection();
        } catch (error) {
          if (isCompatibilityError(error)) {
            compatibilityRejected = true;
            accountSaveOutcome = "rejected";
            var incompatibleCache = readCache(saveUserId);
            deviceSaveOutcome = incompatibleCache && !incompatibleCache.corrupt && incompatibleCache.state
              ? "saved"
              : "unknown";
            emitStatus("Needs attention");
            return;
          }
          if (isConflictError(error)) {
            var latest;
            try {
              latest = await fetchLatestState(saveUserId);
            } catch (refreshError) {
              if (!active || activeUserId !== saveUserId || activationEpoch !== saveEpoch) return;
              console.error("Tend could not read the latest cloud revision after a conflict", refreshError);
              accountSaveOutcome = "rejected";
              var conflictCache = readCache(saveUserId);
              deviceSaveOutcome = conflictCache && !conflictCache.corrupt && conflictCache.state ? "saved" : "unknown";
              emitStatus("Needs attention");
              return;
            }
            if (!active || activeUserId !== saveUserId || activationEpoch !== saveEpoch) return;
            var currentDraft = readCache(saveUserId);
            conflictDraft = currentDraft && !currentDraft.corrupt && currentDraft.state ? currentDraft.state : cached.state;
            workingState = sanitize(conflictDraft);
            if (latest && latest.state && sameState(latest.state, conflictDraft)) {
              revision = Number(latest.revision) || 0;
              pending = false;
              conflicted = false;
              conflictDraft = null;
              workingState = sanitize(latest.state);
              window._tendDirty = false;
              deviceSaveOutcome = writeCache({
                state: latest.state,
                revision: revision,
                pending: false,
                conflict: null
              }) ? "saved" : "unknown";
              accountSaveOutcome = "saved";
              compatibilityRejected = false;
              emitStatus(deviceSaveOutcome === "saved" ? "Saved" : "Needs attention");
              refreshBackupProtection();
              return;
            }
            conflicted = true;
            pending = false;
            window._tendDirty = false;
            deviceSaveOutcome = writeCache({
              state: latest && latest.state ? latest.state : cached.state,
              revision: latest ? Number(latest.revision) : revision,
              pending: false,
              conflict: { draft: conflictDraft, cloudState: latest ? latest.state : null, revision: currentDraft && currentDraft.revision, cloudRevision: latest ? Number(latest.revision) : null }
            }) ? "saved" : "unknown";
            accountSaveOutcome = "rejected";
            emitStatus("Needs attention");
            window.dispatchEvent(new CustomEvent("tend-cloud-conflict", { detail: { draft: clone(conflictDraft), cloud: latest } }));
            return;
          }
          console.error("Tend cloud save failed", error);
          accountSaveOutcome = error && (typeof error.code === "string" || typeof error.status === "number")
            ? "rejected"
            : "unknown";
          var failedCache = readCache(saveUserId);
          deviceSaveOutcome = failedCache && !failedCache.corrupt && failedCache.state ? "saved" : "unknown";
          emitStatus(isOnline() ? "Needs attention" : "Offline");
          return;
        }
      }
    })().finally(function () {
      inFlight = null;
      if (active && pending && !conflicted && isOnline() && activationEpoch !== flushEpoch) scheduleFlush(0);
    });
    return inFlight;
  }
  function setConflictDraft(state, cloudRevision, cloudState) {
    conflictDraft = sanitize(state);
    workingState = conflictDraft;
    conflicted = true;
    revision = Number(cloudRevision) || 0;
    pending = false;
    compatibilityRejected = false;
    deviceSaveOutcome = writeCache({ state: cloudState || undefined, conflict: { draft: conflictDraft, cloudState: cloudState || null, revision: null, cloudRevision: revision }, pending: false })
      ? "saved"
      : "unknown";
    accountSaveOutcome = "rejected";
    emitStatus("Needs attention");
  }
  function getConflictDraft() {
    if (conflictDraft) return clone(conflictDraft);
    var cache = activeUserId && readCache(activeUserId);
    return cache && cache.conflict && cache.conflict.draft ? clone(cache.conflict.draft) : null;
  }
  function keepCloudState(state, cloudRevision) {
    if (!activeUserId) return;
    conflicted = false;
    conflictDraft = null;
    revision = Number(cloudRevision) || 0;
    pending = false;
    compatibilityRejected = false;
    workingState = sanitize(state);
    window._tendDirty = false;
    generation++;
    deviceSaveOutcome = writeCache({ state: state, revision: revision, pending: false, conflict: null })
      ? "saved"
      : "unknown";
    accountSaveOutcome = "saved";
    emitStatus(isOnline() ? "Saved" : "Offline");
  }
  async function initializeState(userId, state) {
    activeUserId = userId;
    if (!isOnline()) {
      activate(activeUserId, state, 0, true);
      return { offline: true };
    }
    var saved = await writeState(activeUserId, state, 0);
    activate(activeUserId, state, saved.revision, false);
    return saved;
  }
  function replaceState(state) {
    if (!active) throw new Error("Your account data has not finished loading.");
    conflicted = false;
    conflictDraft = null;
    queue(state);
    return flush();
  }
  async function beginLegacyTransfer() {
    if (!active || !activeUserId || conflicted) throw new Error("Resolve account sync attention before using GitHub recovery.");
    if (!isOnline()) throw new Error("Connect to the internet before using GitHub recovery.");
    if (pending) await flush();
    if (status !== "Saved" || pending) throw new Error("Save the account data to Supabase before using GitHub recovery.");
    legacyTransfer = true;
    return clone(workingState);
  }
  function endLegacyTransfer() {
    legacyTransfer = false;
    if (active && pending && !conflicted && isOnline()) {
      emitStatus("Saving");
      scheduleFlush(0);
    } else if (active && compatibilityRejected) emitStatus("Needs attention");
    else if (active && !conflicted) emitStatus(isOnline() ? "Saved" : "Offline");
  }
  function deactivate() {
    clearTimeout(timer);
    active = false;
    activeUserId = null;
    revision = 0;
    pending = false;
    conflicted = false;
    legacyTransfer = false;
    conflictDraft = null;
    workingState = null;
    accountSaveOutcome = "unknown";
    compatibilityRejected = false;
    deviceSaveOutcome = "not-attempted";
    backupProtection = { state: "unknown", reasonCode: null, latestAccountRevision: null, latestSourceRevision: null, hasUnresolvedCaptureGap: false };
    backupStatusRequest++;
    generation++;
    activationEpoch++;
    emitStatus("Loading");
  }
  window.addEventListener("online", function () {
    if (!active) return;
    if (pending && !conflicted && !compatibilityRejected) {
      emitStatus("Saving");
      scheduleFlush(0);
    } else if (conflicted || compatibilityRejected) emitStatus("Needs attention");
    else emitStatus("Saved");
  });
  window.addEventListener("offline", function () {
    if (active) emitStatus("Offline");
  });
  return {
    enabled: enabled,
    client: client,
    sanitize: sanitize,
    clone: clone,
    cacheKey: cacheKey,
    readCache: readCache,
    fetchUserState: fetchUserState,
    fetchLatestState: fetchLatestState,
    activate: activate,
    initializeState: initializeState,
    replaceState: replaceState,
    beginLegacyTransfer: beginLegacyTransfer,
    endLegacyTransfer: endLegacyTransfer,
    queue: queue,
    flush: flush,
    setConflictDraft: setConflictDraft,
    getConflictDraft: getConflictDraft,
    keepCloudState: keepCloudState,
    deactivate: deactivate,
    isReady: function () { return active; },
    hasPendingChanges: function () { return pending; },
    activeUserId: function () { return activeUserId; },
    revision: function () { return revision; },
    isConflicted: function () { return conflicted; },
    getStatus: function () { return status; },
    getAccountSaveOutcome: function () { return accountSaveOutcome; },
    isCompatibilityRejected: function () { return compatibilityRejected; },
    getDeviceSaveOutcome: function () { return deviceSaveOutcome; },
    getBackupProtection: function () { return backupProtection; },
    getAccountSyncMessage: accountSyncMessage,
    refreshBackupProtection: refreshBackupProtection
  };
})();
