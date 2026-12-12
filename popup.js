const DEFAULT_DENY_KEYWORDS = [
  "checkout",
  "purchase",
  "payment",
  "billing",
  "credit card",
  "place order",
  "pay now",
  "wire transfer",
  "permanently delete",
  "delete account",
  "delete repository",
  "drop table"
];

const badgeEl = document.getElementById("badge");
const modeBtns = document.querySelectorAll(".mode-btn");
const tabBtns = document.querySelectorAll(".tab-btn");
const tabPanels = document.querySelectorAll(".tab-panel");

const alertBanner = document.getElementById("alertBanner");
const alertText = document.getElementById("alertText");
const dismissAlertBtn = document.getElementById("dismissAlert");

const updateBanner = document.getElementById("updateBanner");
const updateTitle = document.getElementById("updateTitle");
const bannerSelfUpdateBtn = document.getElementById("bannerSelfUpdateBtn");

const clicksEl = document.getElementById("clicks");
const blockedCountEl = document.getElementById("blockedCount");
const observedCountEl = document.getElementById("observedCount");

const delaySelect = document.getElementById("delay");
const blueButtonsToggle = document.getElementById("blueButtonsToggle");
const safetyToggle = document.getElementById("safetyToggle");
const reviewToggle = document.getElementById("reviewToggle");
const allSitesCheckbox = document.getElementById("allSites");

const ghStatus = document.getElementById("ghStatus");
const checkUpdateBtn = document.getElementById("checkUpdate");
const selfUpdateBtn = document.getElementById("selfUpdateBtn");
const updateNote = document.getElementById("updateNote");
const updateNoteText = document.getElementById("updateNoteText");
const reloadNowBtn = document.getElementById("reloadNowBtn");
const copyExtIdBtn = document.getElementById("copyExtIdBtn");
const resetStatsBtn = document.getElementById("resetStats");

const logListEl = document.getElementById("logList");
const clearLogBtn = document.getElementById("clearLog");

const denyInput = document.getElementById("denyInput");
const presetBtns = document.querySelectorAll(".preset-btn");
const resetDenyBtn = document.getElementById("resetDeny");
const saveDenyBtn = document.getElementById("saveDeny");

const localManifestVersion = chrome.runtime.getManifest().version;
let denyEditorDirty = false;
let updatingInProgress = false;

function timeAgo(ts) {
  if (!ts) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 10) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderLogs(logs) {
  if (!Array.isArray(logs) || logs.length === 0) {
    logListEl.innerHTML = `<div class="empty-state">No approval events recorded yet.</div>`;
    return;
  }

  logListEl.innerHTML = logs
    .map((item) => {
      const status = item.status || "approved";
      const badgeLabel =
        status === "blocked" ? "Blocked" : status === "observed" ? "Observed" : "Approved";
      const reasonLine = item.reason ? ` · ${escapeHtml(item.reason)}` : "";
      return `
        <div class="log-item">
          <div class="log-top">
            <span class="pill ${escapeHtml(status)}">${badgeLabel}</span>
            <span class="log-time">${timeAgo(item.ts)}</span>
          </div>
          <div class="log-summary" title="${escapeHtml(item.summary)}">${escapeHtml(item.summary || "Muse action")}</div>
          <div class="log-meta">Button: "${escapeHtml(item.label || "allow")}"${reasonLine}</div>
        </div>
      `;
    })
    .join("");
}

function render(state) {
  const mode = typeof state.mode === "string" ? state.mode : state.enabled === false ? "paused" : "auto";
  const delayMs = typeof state.delayMs === "number" ? state.delayMs : 1500;

  modeBtns.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === mode);
  });

  badgeEl.className = "badge";
  if (mode === "observe") {
    badgeEl.textContent = "Observe Only";
    badgeEl.classList.add("observe");
  } else if (mode === "paused") {
    badgeEl.textContent = "Paused";
    badgeEl.classList.add("paused");
  } else {
    badgeEl.textContent = "Auto Approve";
  }

  if (state.rateLimitPaused) {
    alertBanner.classList.add("show");
    alertText.textContent = "Auto-paused: 25+ clicks/min loop guard triggered.";
  } else if (state.blockedAlert) {
    alertBanner.classList.add("show");
    alertText.textContent = "Safety Guard blocked a sensitive prompt (see Activity Log).";
  } else {
    alertBanner.classList.remove("show");
  }

  clicksEl.textContent = String(state.clicks || 0);
  if (blockedCountEl) blockedCountEl.textContent = String(state.blockedCount || 0);
  observedCountEl.textContent = String(state.observedCount || 0);

  delaySelect.value = String(delayMs);
  blueButtonsToggle.checked = state.blueButtonsMode !== false;
  safetyToggle.checked = state.safetyGuardEnabled !== false;
  reviewToggle.checked = state.autoReviewBanners !== false;
  allSitesCheckbox.checked = state.allSitesMode !== false;

  if (!denyEditorDirty) {
    const list = Array.isArray(state.denyKeywords) ? state.denyKeywords : DEFAULT_DENY_KEYWORDS;
    denyInput.value = list.join("\n");
  }

  if (state.hasUpdate && state.remoteVersion) {
    updateBanner.classList.add("show");
    updateTitle.textContent = `Update v${state.remoteVersion} available!`;
    ghStatus.textContent = `v${localManifestVersion} → v${state.remoteVersion} ready`;
  } else {
    updateBanner.classList.remove("show");
    if (state.updateCheckError) {
      ghStatus.textContent = `v${localManifestVersion} · Offline`;
    } else if (state.remoteVersion) {
      ghStatus.textContent = `v${localManifestVersion} · Up to date`;
    } else {
      ghStatus.textContent = `v${localManifestVersion} · GitHub connected`;
    }
  }

  if (state.updateStatus === "manual_extract_needed") {
    updateNote.classList.add("show");
  } else if (state.updateStatus === "error" && state.updateError) {
    updateNote.classList.add("show");
    updateNoteText.textContent = `Update error: ${state.updateError}`;
  }

  renderLogs(state.activityLog);
}

function loadState() {
  chrome.storage.local.get(
    {
      mode: "auto",
      enabled: true,
      clicks: 0,
      blockedCount: 0,
      observedCount: 0,
      delayMs: 1500,
      blueButtonsMode: true,
      safetyGuardEnabled: true,
      autoReviewBanners: true,
      allSitesMode: true,
      denyKeywords: DEFAULT_DENY_KEYWORDS,
      activityLog: [],
      blockedAlert: false,
      rateLimitPaused: false,
      hasUpdate: false,
      remoteVersion: "",
      updateCheckError: "",
      updateStatus: "",
      updateError: ""
    },
    render
  );
}

function triggerSelfUpdate() {
  if (updatingInProgress) return;
  updatingInProgress = true;
  selfUpdateBtn.disabled = true;
  bannerSelfUpdateBtn.disabled = true;
  selfUpdateBtn.textContent = "Downloading...";
  bannerSelfUpdateBtn.textContent = "Downloading...";
  ghStatus.textContent = "Downloading ZIP from GitHub...";

  chrome.runtime.sendMessage({ type: "DOWNLOAD_AND_SELF_UPDATE" }, (res) => {
    updatingInProgress = false;
    selfUpdateBtn.disabled = false;
    bannerSelfUpdateBtn.disabled = false;
    selfUpdateBtn.textContent = "Update & Reload";
    bannerSelfUpdateBtn.textContent = "Update & Reload";

    if (res && res.ok) {
      ghStatus.textContent = "Updated! Reloading extension...";
    } else {
      updateNote.classList.add("show");
      if (res && res.stage === "extract") {
        ghStatus.textContent = "ZIP downloaded! Extract & click Reload";
      } else {
        ghStatus.textContent = "Download failed — check connection";
      }
    }
    loadState();
  });
}

modeBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    const nextMode = btn.dataset.mode;
    chrome.storage.local.set(
      {
        mode: nextMode,
        enabled: nextMode !== "paused",
        rateLimitPaused: false
      },
      loadState
    );
  });
});

tabBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = btn.dataset.tab;
    tabBtns.forEach((b) => b.classList.toggle("active", b === btn));
    tabPanels.forEach((p) => p.classList.toggle("active", p.id === `tab-${target}`));
  });
});

dismissAlertBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "CLEAR_ALERTS" }, loadState);
});

delaySelect.addEventListener("change", () => {
  chrome.storage.local.set({ delayMs: Number(delaySelect.value) || 1500 }, loadState);
});

blueButtonsToggle.addEventListener("change", () => {
  chrome.storage.local.set({ blueButtonsMode: blueButtonsToggle.checked }, loadState);
});

safetyToggle.addEventListener("change", () => {
  chrome.storage.local.set({ safetyGuardEnabled: safetyToggle.checked }, loadState);
});

reviewToggle.addEventListener("change", () => {
  chrome.storage.local.set({ autoReviewBanners: reviewToggle.checked }, loadState);
});

allSitesCheckbox.addEventListener("change", () => {
  chrome.storage.local.set({ allSitesMode: allSitesCheckbox.checked }, loadState);
});

resetStatsBtn.addEventListener("click", () => {
  chrome.storage.local.set({ clicks: 0, blockedCount: 0, observedCount: 0 }, loadState);
});

clearLogBtn.addEventListener("click", () => {
  chrome.storage.local.set({ activityLog: [], blockedAlert: false }, loadState);
});

denyInput.addEventListener("input", () => {
  denyEditorDirty = true;
});

presetBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    const kw = btn.dataset.kw;
    const lines = denyInput.value
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!lines.some((l) => l.toLowerCase() === kw.toLowerCase())) {
      lines.push(kw);
      denyInput.value = lines.join("\n");
      denyEditorDirty = true;
    }
  });
});

saveDenyBtn.addEventListener("click", () => {
  const list = denyInput.value
    .split(/\r?\n/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  denyEditorDirty = false;
  saveDenyBtn.textContent = "Saved!";
  chrome.storage.local.set({ denyKeywords: list }, () => {
    setTimeout(() => {
      saveDenyBtn.textContent = "Save Rules";
    }, 900);
    loadState();
  });
});

resetDenyBtn.addEventListener("click", () => {
  denyEditorDirty = false;
  chrome.storage.local.set({ denyKeywords: DEFAULT_DENY_KEYWORDS }, loadState);
});

checkUpdateBtn.addEventListener("click", () => {
  checkUpdateBtn.disabled = true;
  checkUpdateBtn.textContent = "...";
  chrome.runtime.sendMessage({ type: "CHECK_GITHUB_UPDATE" }, () => {
    checkUpdateBtn.disabled = false;
    checkUpdateBtn.textContent = "Check";
    loadState();
  });
});

selfUpdateBtn.addEventListener("click", triggerSelfUpdate);
bannerSelfUpdateBtn.addEventListener("click", triggerSelfUpdate);

reloadNowBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "RELOAD_EXTENSION_NOW" });
});

copyExtIdBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(chrome.runtime.id);
    copyExtIdBtn.textContent = "Copied ID!";
    setTimeout(() => {
      copyExtIdBtn.textContent = "Copy Extension ID";
    }, 1200);
  } catch (_) {}
});

chrome.storage.onChanged.addListener(loadState);
loadState();
