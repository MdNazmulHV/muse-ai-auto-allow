// Muse AI Auto Allow v2.0.0 - Service Worker
const GITHUB_OWNER = "mdnazmulhv-xirus";
const GITHUB_REPO = "muse-ai-auto-allow";
const GITHUB_BRANCH = "main";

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
      rateLimitPaused: false
    });

    if (state.rateLimitPaused) {
      chrome.action.setBadgeText({ text: "LIM" });
      chrome.action.setBadgeBackgroundColor({ color: "#dc2626" });
    } else if (state.blockedAlert) {
      chrome.action.setBadgeText({ text: "!" });
      chrome.action.setBadgeBackgroundColor({ color: "#ef4444" });
    } else if (state.hasUpdate) {
      chrome.action.setBadgeText({ text: "NEW" });
      chrome.action.setBadgeBackgroundColor({ color: "#f59e0b" });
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
      if (!isMuseUrl(tab.url) && tab.active) continue;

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

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.mode || changes.hasUpdate || changes.blockedAlert || changes.rateLimitPaused)) {
    syncBadge();
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (tab && isMuseUrl(tab.url) && tab.autoDiscardable !== false) {
    chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => {});
  }
  if (changeInfo.status === "complete" && tab && isMuseUrl(tab.url)) {
    pulseBackgroundTabs();
  }
});

chrome.tabs.onActivated.addListener(() => {
  keepMuseTabsAwake();
  pulseBackgroundTabs();
});

chrome.windows.onFocusChanged.addListener(() => {
  keepMuseTabsAwake();
  pulseBackgroundTabs();
});

chrome.runtime.onInstalled.addListener(() => {
  keepMuseTabsAwake();
  injectIntoOpenTabs();
  checkGitHubUpdate();
  syncBadge();
  chrome.alarms.create("github-update-check", { periodInMinutes: 30 });
  chrome.alarms.create("background-tab-keepalive", { periodInMinutes: 0.5 });
});

chrome.runtime.onStartup.addListener(() => {
  keepMuseTabsAwake();
  injectIntoOpenTabs();
  checkGitHubUpdate();
  syncBadge();
  chrome.alarms.create("github-update-check", { periodInMinutes: 30 });
  chrome.alarms.create("background-tab-keepalive", { periodInMinutes: 0.5 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "github-update-check") {
    checkGitHubUpdate();
  } else if (alarm.name === "background-tab-keepalive") {
    keepMuseTabsAwake();
    pulseBackgroundTabs();
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === "CHECK_GITHUB_UPDATE") {
    checkGitHubUpdate().then(sendResponse);
    return true;
  }
  if (msg.type === "CLEAR_ALERTS") {
    chrome.storage.local.set({ blockedAlert: false, rateLimitPaused: false }).then(() => {
      syncBadge();
      sendResponse({ ok: true });
    });
    return true;
  }
});
