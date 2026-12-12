// Muse AI Auto Allow v2.2.0 - Service Worker (1-Click GitHub Self-Update & Reload + Background Waker)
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

function downloadGitHubZip() {
  return new Promise((resolve, reject) => {
    const url = `${ZIP_DOWNLOAD_URL}?t=${Date.now()}`;
    chrome.downloads.download(
      {
        url,
        filename: "muse-ai-auto-allow-update.zip",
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
  if (msg.type === "DOWNLOAD_AND_SELF_UPDATE") {
    downloadAndSelfUpdate().then(sendResponse);
    return true;
  }
  if (msg.type === "RELOAD_EXTENSION_NOW") {
    chrome.runtime.reload();
    return false;
  }
  if (msg.type === "CLEAR_ALERTS") {
    chrome.storage.local.set({ blockedAlert: false, rateLimitPaused: false }).then(() => {
      syncBadge();
      sendResponse({ ok: true });
    });
    return true;
  }
});
