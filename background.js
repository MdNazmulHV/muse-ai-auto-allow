// Muse AI Auto Allow v1.6.0 - Service Worker (Background Tab Waker + GitHub Sync)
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

// Prevent Brave Memory Saver from discarding/freezing Muse AI tabs in the background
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

// Inject content.js into all open web tabs immediately on install/reload/startup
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

// Actively ping background tabs via executeScript so Chromium wakes their V8 isolate
// even when the tab is hidden, occluded, or in another window
async function pulseBackgroundTabs() {
  try {
    const { enabled = true } = await chrome.storage.local.get({ enabled: true });
    if (!enabled) return;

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

    if (hasUpdate) {
      chrome.action.setBadgeText({ text: "NEW" });
      chrome.action.setBadgeBackgroundColor({ color: "#f59e0b" });
    } else {
      chrome.action.setBadgeText({ text: "" });
    }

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
  chrome.alarms.create("github-update-check", { periodInMinutes: 30 });
  chrome.alarms.create("background-tab-keepalive", { periodInMinutes: 0.5 });
});

chrome.runtime.onStartup.addListener(() => {
  keepMuseTabsAwake();
  injectIntoOpenTabs();
  checkGitHubUpdate();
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
  if (msg && msg.type === "CHECK_GITHUB_UPDATE") {
    checkGitHubUpdate().then(sendResponse);
    return true;
  }
});
