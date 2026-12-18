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

const DEFAULT_AUTO_CONTINUE_PROMPT =
  "Continue autonomously. First check the current state and do not repeat completed work. Make small decisions yourself instead of asking. If one item is blocked, skip it, record the exact blocker, and continue with the next item. If all assigned work is complete, find the next most relevant safe work inside the same goal and do it. Stop only for payment, password, OTP, CAPTCHA, account restriction, irreversible deletion, or sending outside the approved scope. Report only verified progress, blockers, and the next task.";

const localVersion = chrome.runtime.getManifest().version;

const statusPill = document.getElementById("statusPill");
const statusText = document.getElementById("statusText");
const subStatus = document.getElementById("subStatus");

const alertBar = document.getElementById("alertBar");
const alertMsg = document.getElementById("alertMsg");
const dismissAlertBtn = document.getElementById("dismissAlertBtn");

const tileAutoAllow = document.getElementById("tileAutoAllow");
const badgeAutoAllow = document.getElementById("badgeAutoAllow");
const pillAllowOnly = document.getElementById("pillAllowOnly");
const pillIncludeSend = document.getElementById("pillIncludeSend");

const tileAutoLoop = document.getElementById("tileAutoLoop");
const badgeAutoLoop = document.getElementById("badgeAutoLoop");

const tileTabGuard = document.getElementById("tileTabGuard");
const badgeTabGuard = document.getElementById("badgeTabGuard");

const tileAutoLogin = document.getElementById("tileAutoLogin");
const badgeAutoLogin = document.getElementById("badgeAutoLogin");

const statApproved = document.getElementById("statApproved");
const statClosedTabs = document.getElementById("statClosedTabs");
const statBlocked = document.getElementById("statBlocked");

const navMainBtn = document.getElementById("navMainBtn");
const navLogsBtn = document.getElementById("navLogsBtn");
const navRulesBtn = document.getElementById("navRulesBtn");
const navSettingsBtn = document.getElementById("navSettingsBtn");

const viewMain = document.getElementById("view-main");
const viewLogs = document.getElementById("view-logs");
const viewRules = document.getElementById("view-rules");
const viewSettings = document.getElementById("view-settings");

const updateReloadBtn = document.getElementById("updateReloadBtn");
const updateReloadLabel = document.getElementById("updateReloadLabel");
const updatePanel = document.getElementById("updatePanel");
const updatePanelText = document.getElementById("updatePanelText");
const reloadExtBtn = document.getElementById("reloadExtBtn");
const copyIdBtn = document.getElementById("copyIdBtn");

const pauseBtn = document.getElementById("pauseBtn");
const pauseBtnText = document.getElementById("pauseBtnText");

const logList = document.getElementById("logList");
const clearLogBtn = document.getElementById("clearLogBtn");
const resetStatsBtn = document.getElementById("resetStatsBtn");
const backFromLogsBtn = document.getElementById("backFromLogsBtn");

const denyTextarea = document.getElementById("denyTextarea");
const allowWordsInput = document.getElementById("allowWordsInput");
const resetDenyBtn = document.getElementById("resetDenyBtn");
const saveDenyBtn = document.getElementById("saveDenyBtn");
const backFromRulesBtn = document.getElementById("backFromRulesBtn");

const activeSiteBar = document.getElementById("activeSiteBar");
const activeSiteLabel = document.getElementById("activeSiteLabel");
const toggleExcludeSiteBtn = document.getElementById("toggleExcludeSiteBtn");

const modeSelect = document.getElementById("modeSelect");
const delaySelect = document.getElementById("delaySelect");
const maxTabsSelect = document.getElementById("maxTabsSelect");
const loopIdleSelect = document.getElementById("loopIdleSelect");
const loopMaxSelect = document.getElementById("loopMaxSelect");
const loginEmailInput = document.getElementById("loginEmailInput");
const ruleDomainInput = document.getElementById("ruleDomainInput");
const ruleEmailInput = document.getElementById("ruleEmailInput");
const addRuleBtn = document.getElementById("addRuleBtn");
const siteRulesTextarea = document.getElementById("siteRulesTextarea");
const excludeInput = document.getElementById("excludeInput");
const addExcludeBtn = document.getElementById("addExcludeBtn");
const excludedTextarea = document.getElementById("excludedTextarea");
const loopPromptTextarea = document.getElementById("loopPromptTextarea");
const checkUpdateBtn = document.getElementById("checkUpdateBtn");
const saveSettingsBtn = document.getElementById("saveSettingsBtn");
const backFromSettingsBtn = document.getElementById("backFromSettingsBtn");

let dirtySettings = false;
let dirtyRules = false;
let updating = false;
let activeHost = "";
let excludedDomains = [];

function normalizeDomain(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, "")
    .replace(/^\*\./, "")
    .replace(/[\/?#].*$/, "")
    .replace(/:\d+$/, "")
    .trim();
}

function matchesDomain(host, pat) {
  const h = normalizeDomain(host);
  const p = normalizeDomain(pat);
  if (!h || !p) return false;
  return h === p || h.endsWith(`.${p}`);
}

function parseExcluded(raw) {
  const seen = new Set();
  const out = [];
  for (const part of String(raw || "").split(/\r?\n|,/)) {
    const clean = normalizeDomain(part);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

function showView(name) {
  viewMain.classList.toggle("active", name === "main");
  viewLogs.classList.toggle("active", name === "logs");
  viewRules.classList.toggle("active", name === "rules");
  viewSettings.classList.toggle("active", name === "settings");

  navMainBtn.classList.toggle("active", name === "main");
  navLogsBtn.classList.toggle("active", name === "logs");
  navRulesBtn.classList.toggle("active", name === "rules");
  navSettingsBtn.classList.toggle("active", name === "settings");
}

function refreshSiteExcludeBar() {
  if (!activeHost || activeHost === "accounts.google.com" || /(^|\.)muse\.ai$/i.test(activeHost)) {
    activeSiteBar.classList.remove("show");
    return;
  }
  activeSiteBar.classList.add("show");
  activeSiteLabel.textContent = activeHost;
  const isEx = excludedDomains.some((d) => matchesDomain(activeHost, d));
  toggleExcludeSiteBtn.textContent = isEx ? "Allow" : "Exclude";
}

function formatTime(ts) {
  if (!ts) return "";
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 10) return "Just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}

function esc(v) {
  return String(v || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderLogs(logs) {
  if (!Array.isArray(logs) || logs.length === 0) {
    logList.innerHTML = `<div class="empty">No events yet.</div>`;
    return;
  }
  logList.innerHTML = logs
    .map(
      (item) => `
      <div class="log-card">
        <div class="log-top">
          <span>${esc(item.status || "approved")}</span>
          <span>${formatTime(item.ts)}</span>
        </div>
        <div class="log-main">${esc(item.summary || item.label || "Muse action")}</div>
      </div>`
    )
    .join("");
}

function render(state) {
  const mode = typeof state.mode === "string" ? state.mode : state.enabled === false ? "paused" : "auto";
  const allowOn = state.autoAllowEnabled !== false;
  const sendOn = state.includeSendActions !== false;
  const loopOn = state.autoContinueEnabled === true;
  const tabGuardOn = state.tabGuardEnabled !== false;
  const maxTabs = Math.max(3, Number(state.maxTabsGuard) || 15);
  const loginOn = state.autoGoogleLogin !== false;

  statusPill.className = "status-pill";
  if (mode === "paused") {
    statusPill.classList.add("paused");
    statusText.textContent = "Paused";
    subStatus.textContent = `v${localVersion} · Stopped`;
    pauseBtn.classList.add("resume");
    pauseBtnText.textContent = "Resume";
  } else if (mode === "observe") {
    statusPill.classList.add("observe");
    statusText.textContent = "Observe";
    subStatus.textContent = `v${localVersion} · Dry run`;
    pauseBtn.classList.remove("resume");
    pauseBtnText.textContent = "Pause";
  } else {
    statusText.textContent = "Active";
    subStatus.textContent = `v${localVersion} · Connected`;
    pauseBtn.classList.remove("resume");
    pauseBtnText.textContent = "Pause";
  }

  if (state.rateLimitPaused || state.autoContinueStopReason || state.blockedAlert) {
    alertBar.classList.add("show");
    alertMsg.textContent =
      state.autoContinueStopReason ||
      (state.rateLimitPaused ? "Rate guard paused." : "Blocked by safety rule.");
  } else {
    alertBar.classList.remove("show");
  }

  // Tiles
  tileAutoAllow.classList.toggle("active", allowOn);
  tileAutoAllow.setAttribute("aria-pressed", String(allowOn));
  badgeAutoAllow.textContent = allowOn ? "ON" : "OFF";

  pillAllowOnly.classList.toggle("selected", !sendOn);
  pillIncludeSend.classList.toggle("selected", sendOn);

  tileAutoLoop.classList.toggle("active", loopOn);
  tileAutoLoop.setAttribute("aria-pressed", String(loopOn));
  badgeAutoLoop.textContent = loopOn ? "ON" : "OFF";

  tileTabGuard.classList.toggle("active", tabGuardOn);
  tileTabGuard.setAttribute("aria-pressed", String(tabGuardOn));
  badgeTabGuard.textContent = tabGuardOn ? `MAX ${maxTabs}` : "OFF";

  tileAutoLogin.classList.toggle("active", loginOn);
  tileAutoLogin.setAttribute("aria-pressed", String(loginOn));
  badgeAutoLogin.textContent = loginOn ? "ON" : "OFF";

  // Metrics
  statApproved.textContent = String(state.clicks || 0);
  statClosedTabs.textContent = String(state.closedTabsCount || 0);
  statBlocked.textContent = String(state.blockedCount || 0);

  // Update button next to GitHub when update available
  if (state.hasUpdate && state.remoteVersion) {
    updateReloadBtn.classList.add("show");
    updateReloadLabel.textContent = `Update v${state.remoteVersion}`;
  } else {
    updateReloadBtn.classList.remove("show");
  }

  if (state.updateStatus === "manual_extract_needed" || state.updateStatus === "error") {
    updatePanel.classList.add("show");
    if (state.updateError) {
      updatePanelText.textContent = `${state.updateError}, extract ZIP or click Reload:`;
    }
  }

  excludedDomains = Array.isArray(state.excludedLoginSites)
    ? state.excludedLoginSites.map(normalizeDomain).filter(Boolean)
    : [];
  refreshSiteExcludeBar();

  if (!dirtySettings) {
    modeSelect.value = mode;
    delaySelect.value = String(state.delayMs || 1500);
    maxTabsSelect.value = String(maxTabs);
    loopIdleSelect.value = String(state.autoContinueIdleSec || 25);
    loopMaxSelect.value = String(state.autoContinueMaxTurns || 5);
    loginEmailInput.value = state.loginEmail || "";
    siteRulesTextarea.value = state.siteEmailRules || "";
    excludedTextarea.value = excludedDomains.join("\n");
    loopPromptTextarea.value = state.autoContinuePrompt || DEFAULT_AUTO_CONTINUE_PROMPT;
  }

  if (!dirtyRules) {
    const list = Array.isArray(state.denyKeywords) ? state.denyKeywords : DEFAULT_DENY_KEYWORDS;
    denyTextarea.value = list.join("\n");
    if (allowWordsInput) allowWordsInput.value = (Array.isArray(state.allowWords) ? state.allowWords : []).join("\n");
  }

  renderLogs(state.activityLog);
}

function load() {
  chrome.storage.local.get(
    {
      mode: "auto",
      enabled: true,
      autoAllowEnabled: true,
      includeSendActions: true,
      autoContinueEnabled: false,
      tabGuardEnabled: true,
      maxTabsGuard: 15,
      autoGoogleLogin: true,
      clicks: 0,
      closedTabsCount: 0,
      blockedCount: 0,
      delayMs: 1500,
      autoContinueIdleSec: 25,
      autoContinueMaxTurns: 5,
      autoContinuePrompt: DEFAULT_AUTO_CONTINUE_PROMPT,
      autoContinueStopReason: "",
      loginEmail: "",
      siteEmailRules: "",
      excludedLoginSites: [],
      denyKeywords: DEFAULT_DENY_KEYWORDS,
      allowWords: [],
      activityLog: [],
      blockedAlert: false,
      rateLimitPaused: false,
      hasUpdate: false,
      remoteVersion: "",
      updateStatus: "",
      updateError: ""
    },
    render
  );
}

// Tile interactions
tileAutoAllow.addEventListener("click", (e) => {
  if (e.target.closest(".sub-pill")) return;
  chrome.storage.local.get({ autoAllowEnabled: true }, (r) => {
    chrome.storage.local.set({ autoAllowEnabled: !(r.autoAllowEnabled !== false) }, load);
  });
});

pillAllowOnly.addEventListener("click", (e) => {
  e.stopPropagation();
  chrome.storage.local.set({ autoAllowEnabled: true, includeSendActions: false }, load);
});

pillIncludeSend.addEventListener("click", (e) => {
  e.stopPropagation();
  chrome.storage.local.set({ autoAllowEnabled: true, includeSendActions: true }, load);
});

tileAutoLoop.addEventListener("click", () => {
  chrome.storage.local.get({ autoContinueEnabled: false }, (r) => {
    const next = !r.autoContinueEnabled;
    chrome.storage.local.set(
      {
        autoContinueEnabled: next,
        autoContinueStopReason: "",
        autoContinueCount: next ? 0 : undefined
      },
      load
    );
  });
});

tileTabGuard.addEventListener("click", () => {
  chrome.storage.local.get({ tabGuardEnabled: true }, (r) => {
    chrome.storage.local.set({ tabGuardEnabled: !(r.tabGuardEnabled !== false) }, load);
  });
});

tileAutoLogin.addEventListener("click", () => {
  chrome.storage.local.get({ autoGoogleLogin: true }, (r) => {
    chrome.storage.local.set({ autoGoogleLogin: !(r.autoGoogleLogin !== false) }, load);
  });
});

pauseBtn.addEventListener("click", () => {
  chrome.storage.local.get({ mode: "auto" }, (r) => {
    const next = r.mode === "paused" ? "auto" : "paused";
    chrome.storage.local.set({ mode: next, enabled: next !== "paused", rateLimitPaused: false }, load);
  });
});

dismissAlertBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "CLEAR_ALERTS" }, load);
});

// Navigation
navMainBtn.addEventListener("click", () => showView("main"));
navLogsBtn.addEventListener("click", () => showView("logs"));
navRulesBtn.addEventListener("click", () => showView("rules"));
navSettingsBtn.addEventListener("click", () => showView("settings"));
backFromLogsBtn.addEventListener("click", () => showView("main"));
backFromRulesBtn.addEventListener("click", () => showView("main"));
backFromSettingsBtn.addEventListener("click", () => showView("main"));

// Update & Reload
updateReloadBtn.addEventListener("click", () => {
  if (updating) return;
  updating = true;
  updateReloadBtn.disabled = true;
  updateReloadLabel.textContent = "Updating...";

  chrome.runtime.sendMessage({ type: "DOWNLOAD_AND_SELF_UPDATE" }, (res) => {
    updating = false;
    updateReloadBtn.disabled = false;
    if (!(res && res.ok)) {
      updatePanel.classList.add("show");
    }
    load();
  });
});

reloadExtBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "RELOAD_EXTENSION_NOW" });
});

copyIdBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(chrome.runtime.id);
    copyIdBtn.textContent = "Copied";
    setTimeout(() => {
      copyIdBtn.textContent = "Copy ID";
    }, 1000);
  } catch (_) {}
});

// Logs & Rules & Settings
clearLogBtn.addEventListener("click", () => {
  chrome.storage.local.set({ activityLog: [], blockedAlert: false }, load);
});

resetStatsBtn.addEventListener("click", () => {
  chrome.storage.local.set({ clicks: 0, closedTabsCount: 0, blockedCount: 0 }, load);
});

denyTextarea.addEventListener("input", () => {
  dirtyRules = true;
});
if (allowWordsInput) allowWordsInput.addEventListener("input", () => { dirtyRules = true; });

saveDenyBtn.addEventListener("click", () => {
  const list = denyTextarea.value
    .split(/\r?\n/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const allowWords = [...new Set((allowWordsInput ? allowWordsInput.value : "").split(/[\r\n,]+/).map((w) => w.trim().toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ")).filter(Boolean))];
  dirtyRules = false;
  chrome.storage.local.set({ denyKeywords: list, allowWords }, load);
});

resetDenyBtn.addEventListener("click", () => {
  dirtyRules = false;
  chrome.storage.local.set({ denyKeywords: DEFAULT_DENY_KEYWORDS, allowWords: [] }, load);
});

[loginEmailInput, siteRulesTextarea, excludedTextarea, loopPromptTextarea].forEach((el) => {
  el.addEventListener("input", () => {
    dirtySettings = true;
  });
});

addRuleBtn.addEventListener("click", () => {
  const d = normalizeDomain(ruleDomainInput.value);
  const em = ruleEmailInput.value.trim();
  if (!d || !em) return;
  const lines = siteRulesTextarea.value
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.toLowerCase().startsWith(`${d} =`) && !s.toLowerCase().startsWith(`${d}=`));
  lines.push(`${d} = ${em}`);
  siteRulesTextarea.value = lines.join("\n");
  ruleDomainInput.value = "";
  ruleEmailInput.value = "";
  dirtySettings = true;
});

addExcludeBtn.addEventListener("click", () => {
  const d = normalizeDomain(excludeInput.value);
  if (!d) return;
  const list = parseExcluded(excludedTextarea.value);
  if (!list.includes(d)) list.push(d);
  excludedTextarea.value = list.join("\n");
  excludedDomains = list;
  excludeInput.value = "";
  dirtySettings = true;
  refreshSiteExcludeBar();
});

toggleExcludeSiteBtn.addEventListener("click", () => {
  if (!activeHost) return;
  let list = parseExcluded(excludedTextarea.value);
  const exists = list.some((d) => matchesDomain(activeHost, d));
  list = exists ? list.filter((d) => !matchesDomain(activeHost, d)) : [...list, activeHost];
  excludedTextarea.value = list.join("\n");
  excludedDomains = list;
  chrome.storage.local.set({ excludedLoginSites: list }, () => {
    refreshSiteExcludeBar();
    load();
  });
});

checkUpdateBtn.addEventListener("click", () => {
  checkUpdateBtn.textContent = "Checking...";
  chrome.runtime.sendMessage({ type: "CHECK_GITHUB_UPDATE" }, () => {
    checkUpdateBtn.textContent = "Check GitHub update";
    load();
  });
});

saveSettingsBtn.addEventListener("click", () => {
  const nextMode = modeSelect.value;
  const exList = parseExcluded(excludedTextarea.value);
  dirtySettings = false;
  chrome.storage.local.set(
    {
      mode: nextMode,
      enabled: nextMode !== "paused",
      delayMs: Number(delaySelect.value) || 1500,
      maxTabsGuard: Number(maxTabsSelect.value) || 15,
      autoContinueIdleSec: Number(loopIdleSelect.value) || 25,
      autoContinueMaxTurns: Number(loopMaxSelect.value) || 5,
      loginEmail: loginEmailInput.value.trim(),
      siteEmailRules: siteRulesTextarea.value.trim(),
      excludedLoginSites: exList,
      autoContinuePrompt: loopPromptTextarea.value.trim() || DEFAULT_AUTO_CONTINUE_PROMPT
    },
    load
  );
});

chrome.runtime.sendMessage({ type: "GET_ACTIVE_TAB_HOST" }, (res) => {
  if (res && res.ok && res.host) {
    activeHost = res.host;
    refreshSiteExcludeBar();
  }
});

chrome.storage.onChanged.addListener(load);
load();
