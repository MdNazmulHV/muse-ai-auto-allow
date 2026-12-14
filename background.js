// Muse Pilot v2.5.0 - Service Worker
const GITHUB_OWNER = "MdNazmulHV";
const GITHUB_REPO = "muse-ai-auto-allow";
const GITHUB_BRANCH = "main";
const NATIVE_HOST_NAME = "com.xirus.muse_auto_allow_updater";

const RAW_MANIFEST_URL = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/${GITHUB_BRANCH}/manifest.json`;
const REPO_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`;
const ZIP_DOWNLOAD_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/archive/refs/heads/${GITHUB_BRANCH}.zip`;

function compareSemver(remote, local) {
  const rParts = String(remote || "0.0.0").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const lParts = String(local || "0.0.0").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const len = Math.max(rParts.length, lParts.length);
  for (let i = 0; i < len; i++) {
    const r = rParts[i] || 0;
    const l = lParts[i] || 0;
    if (r > l) return 1;
    if (r < l) return -1;
  }
  return 0;
}

function isWebUrl(url) {
  return typeof url === "string" && (url.startsWith("https://") || url.startsWith("http://"));
}

function isMuseUrl(url) {
  return typeof url === "string" && /^https?:\/\/([a-z0-9-]+\.)*muse\.ai(\b|\/|$)/i.test(url);
}

async function syncBadge() {
  try {
    const state = await chrome.storage.local.get({
      mode: "auto",
      hasUpdate: false,
      blockedAlert: false,
      rateLimitPaused: false,
      autoContinueStopReason: ""
    });

    if (state.rateLimitPaused) {
      chrome.action.setBadgeText({ text: "LIM" });
      chrome.action.setBadgeBackgroundColor({ color: "#dc2626" });
    } else if (state.blockedAlert || state.autoContinueStopReason) {
      chrome.action.setBadgeText({ text: "!" });
      chrome.action.setBadgeBackgroundColor({ color: "#ef4444" });
    } else if (state.hasUpdate) {
      chrome.action.setBadgeText({ text: "UPD" });
      chrome.action.setBadgeBackgroundColor({ color: "#2563eb" });
    } else if (state.mode === "observe") {
      chrome.action.setBadgeText({ text: "OBS" });
      chrome.action.setBadgeBackgroundColor({ color: "#2563eb" });
    } else {
      chrome.action.setBadgeText({ text: "" });
    }
  } catch (_) {}
}

async function keepMuseTabsAwake() {
  try {
    const museTabs = await chrome.tabs.query({
      url: ["*://muse.ai/*", "*://*.muse.ai/*"]
    });
    for (const tab of museTabs) {
      if (!tab.id) continue;
      if (tab.autoDiscardable !== false) {
        try {
          await chrome.tabs.update(tab.id, { autoDiscardable: false });
        } catch (_) {}
      }
    }
    return museTabs.length > 0;
  } catch (_) {
    return false;
  }
}

async function runSmartTabGuard() {
  try {
    const cfg = await chrome.storage.local.get({
      mode: "auto",
      tabGuardEnabled: true,
      maxTabsGuard: 15,
      closedTabsCount: 0
    });

    if (cfg.mode !== "auto" || cfg.tabGuardEnabled === false) return;

    const allTabs = await chrome.tabs.query({});
    if (!Array.isArray(allTabs) || allTabs.length === 0) return;

    const maxTabs = Math.max(3, Number(cfg.maxTabsGuard) || 15);
    const tabsToClose = new Set();

    // 1. Check non-active, non-pinned, non-Muse tabs for "Task Finished" / finished state
    for (const tab of allTabs) {
      if (!tab.id || tab.active || tab.pinned || isMuseUrl(tab.url) || !isWebUrl(tab.url)) {
        continue;
      }

      const title = String(tab.title || "").toLowerCase();
      if (
        title.includes("task finished") ||
        title.includes("tasks finished") ||
        title.includes("finished - muse") ||
        title.startsWith("done - ")
      ) {
        tabsToClose.add(tab.id);
        continue;
      }

      if (!tab.discarded) {
        try {
          const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => {
              const txt = ((document.body && document.body.innerText) || "").toLowerCase();
              return (
                txt.includes("task finished") ||
                txt.includes("tasks finished") ||
                txt.includes("all tasks finished")
              );
            }
          });
          if (results && results[0] && results[0].result === true) {
            tabsToClose.add(tab.id);
          }
        } catch (_) {}
      }
    }

    // 2. Enforce max 15 open tabs cap by closing oldest inactive non-Muse/non-pinned tabs
    if (allTabs.length - tabsToClose.size > maxTabs) {
      const needed = allTabs.length - tabsToClose.size - maxTabs;
      const candidates = allTabs.filter(
        (t) => t.id && !t.active && !t.pinned && !tabsToClose.has(t.id) && !isMuseUrl(t.url)
      );
      for (let i = 0; i < Math.min(needed, candidates.length); i++) {
        tabsToClose.add(candidates[i].id);
      }
    }

    if (tabsToClose.size > 0) {
      const ids = Array.from(tabsToClose);
      await chrome.tabs.remove(ids);
      await chrome.storage.local.set({
        closedTabsCount: (cfg.closedTabsCount || 0) + ids.length
      });
    }
  } catch (_) {}
}

async function injectIntoOpenTabs() {
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (!tab.id || tab.discarded || !isWebUrl(tab.url)) continue;
      if (isMuseUrl(tab.url) && tab.autoDiscardable !== false) {
        try {
          await chrome.tabs.update(tab.id, { autoDiscardable: false });
        } catch (_) {}
      }
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: true },
          world: "MAIN",
          files: ["shadow-hook.js"]
        });
      } catch (_) {}
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: true },
          files: ["content.js"]
        });
      } catch (_) {}
    }
  } catch (_) {}
}

async function pulseBackgroundTabs() {
  try {
    const { mode = "auto" } = await chrome.storage.local.get({ mode: "auto" });
    if (mode === "paused") return;

    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (!tab.id || tab.discarded || !isWebUrl(tab.url)) continue;

      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: true },
          func: () => {
            if (typeof window.__museAutoAllowPulse === "function") {
              window.__museAutoAllowPulse();
            }
          }
        });
      } catch (_) {}
    }
  } catch (_) {}
}

async function checkGitHubUpdate() {
  const localVersion = chrome.runtime.getManifest().version;
  try {
    const res = await fetch(`${RAW_MANIFEST_URL}?t=${Date.now()}`, {
      cache: "no-store"
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const remoteManifest = await res.json();
    const remoteVersion = remoteManifest.version || localVersion;
    const hasUpdate = compareSemver(remoteVersion, localVersion) > 0;

    await chrome.storage.local.set({
      githubRepo: `${GITHUB_OWNER}/${GITHUB_REPO}`,
      repoUrl: REPO_URL,
      zipDownloadUrl: ZIP_DOWNLOAD_URL,
      localVersion,
      remoteVersion,
      hasUpdate,
      lastCheckedAt: Date.now(),
      updateCheckError: ""
    });

    await syncBadge();
    return { ok: true, localVersion, remoteVersion, hasUpdate };
  } catch (err) {
    await chrome.storage.local.set({
      githubRepo: `${GITHUB_OWNER}/${GITHUB_REPO}`,
      repoUrl: REPO_URL,
      zipDownloadUrl: ZIP_DOWNLOAD_URL,
      localVersion,
      lastCheckedAt: Date.now(),
      updateCheckError: err ? String(err.message || err) : "Network error"
    });
    return { ok: false, localVersion, error: String(err) };
  }
}

function downloadGitHubZip() {
  return new Promise((resolve, reject) => {
    const url = `${ZIP_DOWNLOAD_URL}?t=${Date.now()}`;
    chrome.downloads.download(
      {
        url,
        filename: "muse-pilot-update.zip",
        conflictAction: "overwrite",
        saveAs: false
      },
      (downloadId) => {
        if (chrome.runtime.lastError || !downloadId) {
          reject(new Error(chrome.runtime.lastError?.message || "Failed to start ZIP download"));
          return;
        }

        const timeout = setTimeout(() => {
          chrome.downloads.onChanged.removeListener(onChanged);
          reject(new Error("Download timed out"));
        }, 45000);

        function onChanged(delta) {
          if (delta.id !== downloadId) return;
          if (delta.state && delta.state.current === "complete") {
            clearTimeout(timeout);
            chrome.downloads.onChanged.removeListener(onChanged);
            chrome.downloads.search({ id: downloadId }, (items) => {
              const item = items && items[0];
              if (item && item.filename) {
                resolve({ downloadId, filename: item.filename });
              } else {
                reject(new Error("Downloaded ZIP path not found"));
              }
            });
          } else if (delta.state && delta.state.current === "interrupted") {
            clearTimeout(timeout);
            chrome.downloads.onChanged.removeListener(onChanged);
            reject(new Error(delta.error?.current || "Download interrupted"));
          }
        }

        chrome.downloads.onChanged.addListener(onChanged);
      }
    );
  });
}

function applyZipViaNativeHost(zipPath) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendNativeMessage(
        NATIVE_HOST_NAME,
        { action: "update_and_reload", zipPath },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({
              ok: false,
              nativeMissing: true,
              error: chrome.runtime.lastError.message || "Native updater not installed"
            });
            return;
          }
          if (response && response.ok) {
            resolve({ ok: true, response });
          } else {
            resolve({
              ok: false,
              nativeMissing: false,
              error: (response && response.error) || "Updater returned failure"
            });
          }
        }
      );
    } catch (err) {
      resolve({ ok: false, nativeMissing: true, error: String(err) });
    }
  });
}

async function downloadAndSelfUpdate() {
  await chrome.storage.local.set({
    updateStatus: "downloading",
    updateError: ""
  });

  let downloaded;
  try {
    downloaded = await downloadGitHubZip();
  } catch (err) {
    const msg = String(err.message || err);
    await chrome.storage.local.set({
      updateStatus: "error",
      updateError: msg
    });
    return { ok: false, stage: "download", error: msg };
  }

  await chrome.storage.local.set({
    updateStatus: "extracting",
    lastDownloadedZipPath: downloaded.filename
  });

  const applyRes = await applyZipViaNativeHost(downloaded.filename);
  if (applyRes.ok) {
    await chrome.storage.local.set({
      updateStatus: "reloading",
      hasUpdate: false,
      nativeUpdaterConnected: true,
      updateError: ""
    });
    setTimeout(() => {
      chrome.runtime.reload();
    }, 250);
    return { ok: true, autoReloading: true, zipPath: downloaded.filename };
  }

  try {
    chrome.downloads.show(downloaded.downloadId);
  } catch (_) {}

  await chrome.storage.local.set({
    updateStatus: "manual_extract_needed",
    nativeUpdaterConnected: false,
    updateError: applyRes.error || ""
  });

  return {
    ok: false,
    stage: "extract",
    nativeMissing: Boolean(applyRes.nativeMissing),
    zipPath: downloaded.filename,
    error: applyRes.error
  };
}

async function updateTabLoginState(tabId, patch) {
  if (!tabId) return;
  const { tabLoginFlows = {} } = await chrome.storage.local.get({ tabLoginFlows: {} });
  const now = Date.now();

  const cleaned = {};
  for (const [k, v] of Object.entries(tabLoginFlows)) {
    if (v && v.expiresAt && v.expiresAt > now) {
      cleaned[k] = v;
    }
  }

  if (patch === null) {
    delete cleaned[String(tabId)];
  } else {
    cleaned[String(tabId)] = {
      ...(cleaned[String(tabId)] || {}),
      ...patch,
      updatedAt: now,
      expiresAt: now + 6 * 60 * 1000
    };
  }

  await chrome.storage.local.set({ tabLoginFlows: cleaned });
}

chrome.tabs.onCreated.addListener(async (tab) => {
  runSmartTabGuard().catch(() => {});
  try {
    if (!tab || !tab.id || !tab.openerTabId) return;
    const opener = await chrome.tabs.get(tab.openerTabId);
    if (opener && isMuseUrl(opener.url)) {
      let targetHost = "";
      try {
        const candidateUrl = tab.pendingUrl || tab.url || "";
        if (isWebUrl(candidateUrl)) {
          targetHost = new URL(candidateUrl).hostname.toLowerCase();
        }
      } catch (_) {}
      await updateTabLoginState(tab.id, {
        stage: "opened_from_muse",
        targetHost
      });
    }
  } catch (_) {}
});

chrome.tabs.onRemoved.addListener((tabId) => {
  updateTabLoginState(tabId, null).catch(() => {});
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (
    area === "local" &&
    (changes.mode ||
      changes.hasUpdate ||
      changes.blockedAlert ||
      changes.rateLimitPaused ||
      changes.autoContinueStopReason)
  ) {
    syncBadge();
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (tab && isMuseUrl(tab.url) && tab.autoDiscardable !== false) {
    chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => {});
  }
  if (changeInfo.status === "complete" && tab && isWebUrl(tab.url)) {
    pulseBackgroundTabs();
    runSmartTabGuard().catch(() => {});
  }
});

chrome.tabs.onActivated.addListener(() => {
  keepMuseTabsAwake();
  pulseBackgroundTabs();
  runSmartTabGuard().catch(() => {});
});

chrome.windows.onFocusChanged.addListener(() => {
  keepMuseTabsAwake();
  pulseBackgroundTabs();
});

chrome.runtime.onInstalled.addListener(() => {
  keepMuseTabsAwake();
  injectIntoOpenTabs();
  runSmartTabGuard();
  checkGitHubUpdate();
  syncBadge();
  chrome.alarms.create("github-update-check", { periodInMinutes: 30 });
  chrome.alarms.create("background-tab-keepalive", { periodInMinutes: 0.25 });
});

chrome.runtime.onStartup.addListener(() => {
  keepMuseTabsAwake();
  injectIntoOpenTabs();
  runSmartTabGuard();
  checkGitHubUpdate();
  syncBadge();
  chrome.alarms.create("github-update-check", { periodInMinutes: 30 });
  chrome.alarms.create("background-tab-keepalive", { periodInMinutes: 0.25 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "github-update-check") {
    checkGitHubUpdate();
  } else if (alarm.name === "background-tab-keepalive") {
    keepMuseTabsAwake();
    pulseBackgroundTabs();
    runSmartTabGuard();
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === "GET_MUSE_CONTEXT") {
    const tabId = sender?.tab?.id;
    Promise.all([
      keepMuseTabsAwake(),
      chrome.tabs.query({}),
      chrome.storage.local.get({ tabLoginFlows: {}, lastOpenTabClickAt: 0 })
    ]).then(([hasMuseTab, allTabs, data]) => {
      const entry = tabId ? data.tabLoginFlows[String(tabId)] || null : null;
      const validEntry = entry && (!entry.expiresAt || entry.expiresAt > Date.now()) ? entry : null;
      sendResponse({
        tabId: tabId || null,
        hasMuseTab,
        totalOpenTabs: Array.isArray(allTabs) ? allTabs.length : 0,
        flowState: validEntry,
        recentOpenTabClick: Date.now() - (data.lastOpenTabClickAt || 0) < 60000
      });
    });
    return true;
  }
  if (msg.type === "SET_TAB_LOGIN_STATE") {
    const tabId = sender?.tab?.id;
    updateTabLoginState(tabId, msg.patch).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === "GET_ACTIVE_TAB_HOST") {
    chrome.tabs.query({ active: true, currentWindow: true }).then((tabs) => {
      const tab = tabs && tabs[0];
      if (!tab || !isWebUrl(tab.url)) {
        sendResponse({ ok: false, host: "" });
        return;
      }
      try {
        const host = new URL(tab.url).hostname.toLowerCase();
        sendResponse({ ok: true, host });
      } catch (_) {
        sendResponse({ ok: false, host: "" });
      }
    });
    return true;
  }
  if (msg.type === "CHECK_GITHUB_UPDATE") {
    checkGitHubUpdate().then(sendResponse);
    return true;
  }
  if (msg.type === "DOWNLOAD_AND_SELF_UPDATE") {
    downloadAndSelfUpdate().then(sendResponse);
    return true;
  }
  if (msg.type === "RELOAD_EXTENSION_NOW") {
    chrome.runtime.reload();
    return false;
  }
  if (msg.type === "CLEAR_ALERTS") {
    chrome.storage.local
      .set({
        blockedAlert: false,
        rateLimitPaused: false,
        autoContinueStopReason: ""
      })
      .then(() => {
        syncBadge();
        sendResponse({ ok: true });
      });
    return true;
  }
});
