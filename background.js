// Muse AI Auto Allow v1.5.0 - Service Worker & GitHub Update Checker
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

async function injectIntoMuseTabs() {
  try {
    const tabs = await chrome.tabs.query({
      url: ["*://muse.ai/*", "*://*.muse.ai/*"]
    });
    for (const tab of tabs) {
      if (!tab.id || tab.discarded) continue;
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: true },
          files: ["content.js"]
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

chrome.runtime.onInstalled.addListener(() => {
  injectIntoMuseTabs();
  checkGitHubUpdate();
  chrome.alarms.create("github-update-check", { periodInMinutes: 30 });
});

chrome.runtime.onStartup.addListener(() => {
  injectIntoMuseTabs();
  checkGitHubUpdate();
  chrome.alarms.create("github-update-check", { periodInMinutes: 30 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "github-update-check") {
    checkGitHubUpdate();
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "CHECK_GITHUB_UPDATE") {
    checkGitHubUpdate().then(sendResponse);
    return true;
  }
});
