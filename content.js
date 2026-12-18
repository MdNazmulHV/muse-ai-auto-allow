// Muse Pilot v2.5.0 - Content Script
(() => {
  if (typeof window.__museAutoAllowCleanup === "function") {
    try {
      window.__museAutoAllowCleanup();
    } catch (_) {}
  }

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

  const HARD_STOP_PHRASES = [
    { key: "OTP / 2FA verification", patterns: ["enter otp", "one-time password", "verification code", "2fa", "two-factor", "authenticator app", "passkey"] },
    { key: "CAPTCHA / human check", patterns: ["captcha", "cloudflare", "verify you are human", "human verification", "not a robot"] },
    { key: "Weekly / usage limit reached", patterns: ["weekly limit", "usage limit", "allowance reached", "out of credits", "upgrade your plan", "quota exceeded"] },
    { key: "Payment / billing approval", patterns: ["confirm payment", "payment required", "enter card", "credit card details", "billing approval"] },
    { key: "Account restriction / rate limit", patterns: ["account restricted", "account suspended", "temporarily blocked", "try again later", "rate limit"] }
  ];

  const NEGATIVE_SIBLING_LABELS = [
    "deny",
    "don't send",
    "dont send",
    "do not send",
    "decline",
    "cancel",
    "reject",
    "skip",
    "not now",
    "don't edit",
    "dont edit",
    "do not edit"
  ];

  const NEGATIVE_PREFIX_RE = /^(don'?t|do not|never|not|cancel|deny|decline|reject|dismiss|stop|block|skip|no)\b/;
  const NEVER_CLICK_LABEL_RE = /\b(mic|microphone|voice|record|recording|dictate|dictation|listen)\b/;

  const EXCLUDED_BLUE_LABELS = [
    "log in",
    "login",
    "sign in",
    "signin",
    "sign up",
    "signup",
    "register",
    "upgrade",
    "subscribe",
    "search",
    "share",
    "follow",
    "like",
    "edit",
    "close",
    "dismiss",
    "review"
  ];

  const NON_LOGIN_GOOGLE_LABELS = [
    "google search",
    "google maps",
    "google drive",
    "google docs",
    "google sheets",
    "google analytics",
    "google fonts",
    "google cloud",
    "google play",
    "google ads"
  ];

  const MAX_ACTIVITY_LOGS = 30;
  const MAX_RETRIES_PER_BUTTON = 3;
  const MAX_CLICKS_PER_MINUTE = 25;

  let destroyed = false;
  let mode = "auto";
  let autoAllowEnabled = true;
  let includeSendActions = true;
  let delayMs = 1500;
  let allSitesMode = true;
  let blueButtonsMode = true;
  let autoReviewBanners = true;
  let safetyGuardEnabled = true;
  let denyKeywords = [...DEFAULT_DENY_KEYWORDS];
  let customAllowWords = [];

  let autoGoogleLogin = true;
  let autoOpenLoginTab = true;
  let fallbackFirstAccount = false;
  let loginEmail = "";
  let siteEmailRules = "";
  let excludedLoginSites = [];

  let autoContinueEnabled = false;
  let autoContinueIdleSec = 25;
  let autoContinueMaxTurns = 5;
  let autoContinueCount = 0;
  let autoContinuePrompt = DEFAULT_AUTO_CONTINUE_PROMPT;
  let autoContinueGoalAnchor = "";
  let maxTabsGuard = 15;

  let pendingTimer = null;
  let microtaskQueued = false;
  let cooldownUntil = 0;
  let loginCooldownUntil = 0;
  let lastReviewClickAt = 0;
  let lastTakeControlAt = 0;
  let takeControlAttempts = 0;
  let lastDoneClickAt = 0;
  let doneClickAttempts = 0;
  let recentClickTimestamps = [];
  const loggedExcludedKeys = new Set();

  let lastMuseActivityAt = Date.now();
  let lastAutoPromptSentAt = 0;
  let autoContinueSending = false;

  const HOST = window.location.hostname.toLowerCase();
  const IS_MUSE_DOMAIN = /(^|\.)muse\.ai$/i.test(HOST);
  const IS_GOOGLE_ACCOUNTS = HOST === "accounts.google.com";

  function isContextValid() {
    try {
      return !destroyed && Boolean(chrome && chrome.runtime && chrome.runtime.id);
    } catch (_) {
      return false;
    }
  }

  function safeStorageGet(defaults, cb) {
    if (!isContextValid()) return;
    try {
      chrome.storage.local.get(defaults, (res) => {
        if (chrome.runtime.lastError || !isContextValid()) return;
        cb(res || defaults);
      });
    } catch (_) {}
  }

  function safeStorageSet(obj) {
    if (!isContextValid()) return;
    try {
      chrome.storage.local.set(obj, () => {
        void chrome.runtime.lastError;
      });
    } catch (_) {}
  }

  function sendRuntimeMessage(msg) {
    return new Promise((resolve) => {
      if (!isContextValid()) {
        resolve(null);
        return;
      }
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(res || null);
        });
      } catch (_) {
        resolve(null);
      }
    });
  }

  function normalizeDomainPattern(raw) {
    return String(raw || "")
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//i, "")
      .replace(/^\*\./, "")
      .replace(/[\/?#].*$/, "")
      .replace(/:\d+$/, "")
      .trim();
  }

  function parseExcludedSites(raw) {
    if (Array.isArray(raw)) {
      return raw.map(normalizeDomainPattern).filter(Boolean);
    }
    if (typeof raw === "string") {
      return raw
        .split(/\r?\n|,/)
        .map(normalizeDomainPattern)
        .filter(Boolean);
    }
    return [];
  }

  function matchesDomainPattern(hostname, pattern) {
    const h = normalizeDomainPattern(hostname);
    const p = normalizeDomainPattern(pattern);
    if (!h || !p) return false;
    return h === p || h.endsWith(`.${p}`);
  }

  function findMatchedExcludedSite(targetHost) {
    const h = normalizeDomainPattern(targetHost);
    if (!h || excludedLoginSites.length === 0) return null;
    for (const pat of excludedLoginSites) {
      if (matchesDomainPattern(h, pat)) {
        return pat;
      }
    }
    return null;
  }

  function applySettings(r) {
    if (typeof r.mode === "string") {
      mode = r.mode;
    } else if (typeof r.enabled === "boolean") {
      mode = r.enabled ? "auto" : "paused";
    } else {
      mode = "auto";
    }
    autoAllowEnabled = r.autoAllowEnabled !== false;
    includeSendActions = r.includeSendActions !== false;
    delayMs = typeof r.delayMs === "number" ? r.delayMs : 1500;
    allSitesMode = r.allSitesMode !== false;
    blueButtonsMode = r.blueButtonsMode !== false;
    autoReviewBanners = r.autoReviewBanners !== false;
    safetyGuardEnabled = r.safetyGuardEnabled !== false;
    autoGoogleLogin = r.autoGoogleLogin !== false;
    autoOpenLoginTab = r.autoOpenLoginTab !== false;
    fallbackFirstAccount = r.fallbackFirstAccount === true;
    loginEmail = typeof r.loginEmail === "string" ? r.loginEmail.trim() : "";
    siteEmailRules = typeof r.siteEmailRules === "string" ? r.siteEmailRules : "";
    excludedLoginSites = parseExcludedSites(r.excludedLoginSites);

    autoContinueEnabled = r.autoContinueEnabled === true;
    autoContinueIdleSec = Math.max(10, Number(r.autoContinueIdleSec) || 25);
    autoContinueMaxTurns = Math.max(1, Number(r.autoContinueMaxTurns) || 5);
    autoContinueCount = Math.max(0, Number(r.autoContinueCount) || 0);
    autoContinuePrompt =
      typeof r.autoContinuePrompt === "string" && r.autoContinuePrompt.trim()
        ? r.autoContinuePrompt.trim()
        : DEFAULT_AUTO_CONTINUE_PROMPT;
    autoContinueGoalAnchor =
      typeof r.autoContinueGoalAnchor === "string" ? r.autoContinueGoalAnchor.trim() : "";
    maxTabsGuard = Math.max(0, Number(r.maxTabsGuard) || 15);

    if (Array.isArray(r.denyKeywords)) {
      denyKeywords = r.denyKeywords.map((k) => norm(k)).filter(Boolean);
    }
    if (Array.isArray(r.allowWords)) {
      customAllowWords = r.allowWords.map((k) => norm(String(k).replace(/[\u2018\u2019]/g, "'"))).filter(Boolean);
    }
  }

  const STORAGE_DEFAULTS = {
    mode: "auto",
    enabled: true,
    autoAllowEnabled: true,
    includeSendActions: true,
    delayMs: 1500,
    allSitesMode: true,
    blueButtonsMode: true,
    autoReviewBanners: true,
    safetyGuardEnabled: true,
    autoGoogleLogin: true,
    autoOpenLoginTab: true,
    fallbackFirstAccount: false,
    loginEmail: "",
    siteEmailRules: "",
    excludedLoginSites: [],
    autoContinueEnabled: false,
    autoContinueIdleSec: 25,
    autoContinueMaxTurns: 5,
    autoContinueCount: 0,
    autoContinuePrompt: DEFAULT_AUTO_CONTINUE_PROMPT,
    autoContinueGoalAnchor: "",
    maxTabsGuard: 15,
    denyKeywords: DEFAULT_DENY_KEYWORDS,
    allowWords: []
  };

  safeStorageGet(STORAGE_DEFAULTS, (r) => {
    applySettings(r);
    if (mode !== "paused") scheduleScan();
  });

  function onStorageChanged(changes, area) {
    if (area !== "local" || !isContextValid()) return;
    const patch = {};
    for (const key of Object.keys(changes)) {
      patch[key] = changes[key].newValue;
    }
    safeStorageGet(STORAGE_DEFAULTS, (r) => {
      applySettings({ ...r, ...patch });
      if (mode === "paused" && pendingTimer) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      } else if (mode !== "paused") {
        scheduleScan();
      }
    });
  }

  if (isContextValid()) {
    chrome.storage.onChanged.addListener(onStorageChanged);
  }

  function norm(text) {
    return (text || "").trim().toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ");
  }

  function cleanDisplay(text, maxLen = 72) {
    const s = (text || "").trim().replace(/\s+/g, " ");
    return s.length > maxLen ? s.slice(0, maxLen - 1) + "…" : s;
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.disabled || el.getAttribute("aria-disabled") === "true") return false;
    if (el.closest("[inert], [aria-hidden='true']")) return false;

    const style = getComputedStyle(el);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      parseFloat(style.opacity || "1") <= 0.05
    ) {
      return false;
    }

    const rects = el.getClientRects();
    if (!rects || rects.length === 0) return false;

    const rect = el.getBoundingClientRect();
    return rect.width >= 6 && rect.height >= 6;
  }

  function triggerClick(el) {
    const isBackground = document.hidden || document.visibilityState !== "visible";
    try {
      if (!isBackground) {
        el.scrollIntoView({ block: "nearest" });
        el.focus({ preventScroll: true });
      }
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const opts = {
        view: window,
        bubbles: true,
        cancelable: true,
        clientX: cx,
        clientY: cy,
        buttons: 1
      };
      el.dispatchEvent(new PointerEvent("pointerdown", opts));
      el.dispatchEvent(new MouseEvent("mousedown", opts));
      el.dispatchEvent(new PointerEvent("pointerup", opts));
      el.dispatchEvent(new MouseEvent("mouseup", opts));
      el.click();
    } catch (_) {
      try {
        el.click();
      } catch (__) {}
    }
  }

  function appendActivityLog(entry, counterField) {
    safeStorageGet(
      {
        clicks: 0,
        blockedCount: 0,
        observedCount: 0,
        activityLog: []
      },
      (r) => {
        const nextLog = [
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            ts: Date.now(),
            host: window.location.hostname || "muse.ai",
            ...entry
          },
          ...(Array.isArray(r.activityLog) ? r.activityLog : [])
        ].slice(0, MAX_ACTIVITY_LOGS);

        const update = {
          activityLog: nextLog,
          lastClickAt: Date.now()
        };

        if (counterField === "clicks") {
          update.clicks = (r.clicks || 0) + 1;
          update.lastAction = entry.label;
        } else if (counterField === "blocked") {
          update.blockedCount = (r.blockedCount || 0) + 1;
          update.blockedAlert = true;
        } else if (counterField === "observed") {
          update.observedCount = (r.observedCount || 0) + 1;
          update.lastAction = `[Observe] ${entry.label}`;
        }

        safeStorageSet(update);
      }
    );
  }

  function logExcludedLoginOnce(key, label, summary, matchedRule) {
    if (loggedExcludedKeys.has(key)) return;
    loggedExcludedKeys.add(key);
    appendActivityLog(
      {
        status: "observed",
        label,
        summary,
        reason: `Auto-login excluded (${matchedRule})`
      },
      "observed"
    );
  }

  function checkRateLimit() {
    const now = Date.now();
    recentClickTimestamps = recentClickTimestamps.filter((ts) => now - ts < 60000);
    if (recentClickTimestamps.length >= MAX_CLICKS_PER_MINUTE) {
      mode = "paused";
      safeStorageSet({
        mode: "paused",
        enabled: false,
        rateLimitPaused: true
      });
      return false;
    }
    recentClickTimestamps.push(now);
    return true;
  }

  function collectRoots(root, out, visited) {
    if (!root || visited.has(root)) return;
    visited.add(root);
    out.push(root);
    try {
      const all = root.querySelectorAll("*");
      for (const node of all) {
        if (node.shadowRoot) {
          collectRoots(node.shadowRoot, out, visited);
        }
      }
    } catch (_) {}
  }

  function getXirusBarInfo() {
    const hookState = document.documentElement?.dataset?.museXirusState || "";
    const roots = [];
    collectRoots(document, roots, new Set());

    let hasXirusPill = Boolean(hookState);
    let takeControlBtn = null;
    let doneBtn = null;

    for (const root of roots) {
      try {
        const candidates = root.querySelectorAll("button, [role='button'], div, span");
        for (const el of candidates) {
          if (!isVisible(el)) continue;
          const t = norm(el.textContent || el.getAttribute("aria-label") || "");
          if (!t || t.length > 85) continue;

          if (
            t === "xirus" ||
            t.startsWith("xirus working") ||
            t.includes("xirus is paused") ||
            t.includes("you're in control")
          ) {
            hasXirusPill = true;
          }

          if (t === "click to take control" || t === "take control") {
            hasXirusPill = true;
            if (!takeControlBtn) takeControlBtn = el;
          }

          if (t === "done" || t === "✓ done") {
            let cur = el.parentElement;
            let depth = 0;
            while (cur && depth < 5) {
              const boxTxt = norm(cur.textContent || "");
              if (
                boxTxt.length < 160 &&
                (boxTxt.includes("xirus") ||
                  boxTxt.includes("in control") ||
                  boxTxt.includes("paused"))
              ) {
                hasXirusPill = true;
                doneBtn = el;
                break;
              }
              cur = cur.parentElement;
              depth++;
            }
          }
        }
      } catch (_) {}
    }

    return { hookState, hasXirusPill, takeControlBtn, doneBtn };
  }

  function clickXirusControl(action, fallbackEl) {
    try {
      document.dispatchEvent(
        new CustomEvent("MUSE_XIRUS_ACTION", {
          detail: { action }
        })
      );
    } catch (_) {}

    if (fallbackEl && isVisible(fallbackEl)) {
      triggerClick(fallbackEl);
    }
  }

  function resolveEmailForSite(targetHost) {
    const h = normalizeDomainPattern(targetHost || HOST || "");
    if (siteEmailRules && h) {
      const parsedRules = [];
      const lines = siteEmailRules.split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const sep = line.includes("=") ? "=" : line.includes(":") ? ":" : null;
        if (!sep) continue;
        const idx = line.indexOf(sep);
        const domainPart = normalizeDomainPattern(line.slice(0, idx));
        const emailPart = line.slice(idx + 1).trim();
        if (domainPart && emailPart && matchesDomainPattern(h, domainPart)) {
          parsedRules.push({ domain: domainPart, email: emailPart.toLowerCase() });
        }
      }
      parsedRules.sort((a, b) => b.domain.length - a.domain.length);
      if (parsedRules.length > 0) {
        return parsedRules[0].email;
      }
    }
    return loginEmail.toLowerCase();
  }

  function extractExcludedFromTextOrUrl(rawStr) {
    if (!rawStr || excludedLoginSites.length === 0) return null;
    const text = String(rawStr).toLowerCase();
    for (const pat of excludedLoginSites) {
      const escaped = pat.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(^|[^a-z0-9.-])([a-z0-9-]+\\.)*${escaped}([^a-z0-9.-]|$)`, "i");
      if (re.test(text)) {
        return pat;
      }
    }
    return null;
  }

  function getGoogleOAuthExcludedMatch(flowState) {
    if (excludedLoginSites.length === 0) return null;

    if (flowState?.targetHost) {
      const m = findMatchedExcludedSite(flowState.targetHost);
      if (m) return m;
    }

    try {
      const params = new URLSearchParams(window.location.search);
      for (const key of ["redirect_uri", "continue", "origin", "hd", "state", "service"]) {
        const val = params.get(key);
        if (!val) continue;
        try {
          const decoded = decodeURIComponent(val);
          const urlMatch = decoded.match(/https?:\/\/([^\/?#:]+)/i);
          if (urlMatch && urlMatch[1]) {
            const hostMatch = findMatchedExcludedSite(urlMatch[1]);
            if (hostMatch) return hostMatch;
          }
          const textMatch = extractExcludedFromTextOrUrl(decoded);
          if (textMatch) return textMatch;
        } catch (_) {}
      }
    } catch (_) {}

    const headerScope = document.querySelector("h1, h2, [data-primary-action-label], main");
    if (headerScope) {
      const m = extractExcludedFromTextOrUrl(headerScope.innerText || headerScope.textContent || "");
      if (m) return m;
    }

    return null;
  }

  function isLoginUrlOrScreen() {
    const pathAndSearch = `${window.location.pathname} ${window.location.search}`.toLowerCase();
    if (
      /\/(login|signin|sign-in|auth|oauth|sso|account\/login)\b/.test(pathAndSearch) ||
      pathAndSearch.includes("return_to=") ||
      pathAndSearch.includes("next=%2f") ||
      pathAndSearch.includes("next=/") ||
      pathAndSearch.includes("redirect=")
    ) {
      return true;
    }
    const headings = document.querySelectorAll("h1, h2, h3");
    for (const h of headings) {
      if (!isVisible(h)) continue;
      const hTxt = norm(h.textContent || "");
      if (
        hTxt.startsWith("log in") ||
        hTxt.startsWith("login") ||
        hTxt.startsWith("sign in") ||
        hTxt.startsWith("signin") ||
        hTxt.startsWith("welcome back") ||
        hTxt.includes("log in to ") ||
        hTxt.includes("sign in to ")
      ) {
        return true;
      }
    }
    return false;
  }

  function findGoogleSignInButton() {
    const onLoginScreen = isLoginUrlOrScreen();
    const roots = [];
    collectRoots(document, roots, new Set());

    for (const root of roots) {
      const items = root.querySelectorAll(
        "button, a, [role='button'], div[tabindex], input[type='button'], input[type='submit']"
      );
      for (const el of items) {
        if (!isVisible(el)) continue;
        if (el.dataset && el.dataset.museGoogleLoginClicked === "true") continue;

        const labelText = norm(
          el.textContent ||
            el.getAttribute("aria-label") ||
            el.getAttribute("title") ||
            el.value ||
            ""
        );
        if (!labelText || labelText.length > 60) continue;
        if (NON_LOGIN_GOOGLE_LABELS.some((bad) => labelText.includes(bad))) continue;

        const provider = norm(
          `${el.getAttribute("data-provider") || ""} ${el.getAttribute("data-oauth-provider") || ""} ${
            el.getAttribute("data-testid") || ""
          } ${el.id || ""}`
        );
        const href = norm(el.getAttribute("href") || "");

        const isDirectGoogleLabel =
          labelText === "continue with google" ||
          labelText === "sign in with google" ||
          labelText === "signin with google" ||
          labelText === "log in with google" ||
          labelText === "login with google" ||
          labelText === "connect with google" ||
          labelText === "login via google" ||
          labelText === "sign in via google";

        const isContextualGoogleBtn =
          onLoginScreen &&
          (labelText === "google" ||
            labelText === "with google" ||
            labelText === "use google" ||
            /\bgoogle\b/.test(provider));

        const isGoogleOAuthLink = href.includes("accounts.google.com/o/oauth2");

        if (isDirectGoogleLabel || isContextualGoogleBtn || isGoogleOAuthLink) {
          return el;
        }
      }
    }
    return null;
  }

  function findGoogleAccountRow(targetEmail) {
    const target = (targetEmail || "").trim().toLowerCase();

    if (target) {
      const idNodes = document.querySelectorAll("[data-identifier], [data-email]");
      for (const node of idNodes) {
        if (!isVisible(node)) continue;
        const val = (node.getAttribute("data-identifier") || node.getAttribute("data-email") || "")
          .trim()
          .toLowerCase();
        if (val === target) {
          return { el: node, email: target };
        }
      }

      const all = document.querySelectorAll("div, li, span, p, a, button");
      for (const el of all) {
        if (!isVisible(el)) continue;
        if (el.children.length > 0) continue;
        const txt = norm(el.textContent || "");
        if (txt === target) {
          const clickable =
            el.closest("[data-identifier], [data-email], [role='link'], [role='button'], li, a, [tabindex='0']") ||
            el.parentElement?.parentElement ||
            el.parentElement;
          if (clickable && isVisible(clickable)) {
            return { el: clickable, email: target };
          }
        }
      }
    }

    if (!target && fallbackFirstAccount) {
      const accountItems = document.querySelectorAll("[data-identifier], [data-email]");
      for (const item of accountItems) {
        if (!isVisible(item)) continue;
        const id = (item.getAttribute("data-identifier") || item.getAttribute("data-email") || "").trim();
        if (id && id.includes("@")) {
          return { el: item, email: id };
        }
      }
    }

    return null;
  }

  function findGoogleConsentContinueButton() {
    const buttons = document.querySelectorAll("button, [role='button']");
    for (const btn of buttons) {
      if (!isVisible(btn)) continue;
      const t = norm(btn.textContent || btn.getAttribute("aria-label") || "");
      if (t === "continue" || t === "allow") {
        return btn;
      }
    }
    return null;
  }

  async function processLoginAndXirusResume() {
    if (!autoGoogleLogin || mode === "paused") return false;
    if (Date.now() < loginCooldownUntil) return false;

    if (IS_MUSE_DOMAIN) {
      if (!autoOpenLoginTab) return false;
      const buttons = document.querySelectorAll("button, [role='button']");
      for (const btn of buttons) {
        if (!isVisible(btn)) continue;
        if (btn.dataset && btn.dataset.museOpenTabClicked === "true") continue;
        const t = norm(btn.textContent || "");
        if (t !== "open tab") continue;

        const card = btn.parentElement?.parentElement || btn.parentElement;
        const cardTxt = norm(card?.textContent || "");
        if (
          cardTxt.includes("log in") ||
          cardTxt.includes("sign in") ||
          cardTxt.includes("signed out") ||
          cardTxt.includes("login")
        ) {
          const excludedRule = extractExcludedFromTextOrUrl(cardTxt);
          if (excludedRule) {
            btn.dataset.museOpenTabClicked = "true";
            logExcludedLoginOnce(
              `stage1:${excludedRule}`,
              "Open tab (Skipped)",
              `Skipped login card for ${excludedRule}`,
              excludedRule
            );
            return false;
          }

          if (mode === "observe") {
            btn.dataset.museOpenTabClicked = "true";
            appendActivityLog(
              {
                status: "observed",
                label: "Open tab",
                summary: "Login prompt card on muse.ai",
                reason: "Observe Only mode"
              },
              "observed"
            );
            return true;
          }
          if (!checkRateLimit()) return false;
          btn.dataset.museOpenTabClicked = "true";
          loginCooldownUntil = Date.now() + 2500;
          lastMuseActivityAt = Date.now();
          safeStorageSet({ lastOpenTabClickAt: Date.now() });
          triggerClick(btn);
          appendActivityLog(
            {
              status: "approved",
              label: "Open tab",
              summary: "Opened login tab for Muse"
            },
            "clicks"
          );
          return true;
        }
      }
      return false;
    }

    if (!IS_GOOGLE_ACCOUNTS) {
      const excludedRule = findMatchedExcludedSite(HOST);
      if (excludedRule) {
        await sendRuntimeMessage({ type: "SET_TAB_LOGIN_STATE", patch: null });
        if (isLoginUrlOrScreen() || findGoogleSignInButton()) {
          logExcludedLoginOnce(
            `stage2:${HOST}`,
            "Auto Login Skipped",
            `Skipped auto-login on ${HOST}`,
            excludedRule
          );
        }
        return false;
      }
    }

    const { hookState, hasXirusPill, takeControlBtn, doneBtn } = getXirusBarInfo();
    const ctx = await sendRuntimeMessage({ type: "GET_MUSE_CONTEXT" });
    const flowState = ctx?.flowState || null;
    const isMuseActiveContext = Boolean(
      hasXirusPill || flowState || ctx?.hasMuseTab || ctx?.recentOpenTabClick
    );

    if (!isMuseActiveContext) return false;

    if (IS_GOOGLE_ACCOUNTS) {
      const excludedGoogleTarget = getGoogleOAuthExcludedMatch(flowState);
      if (excludedGoogleTarget) {
        await sendRuntimeMessage({ type: "SET_TAB_LOGIN_STATE", patch: null });
        logExcludedLoginOnce(
          `stage3:${excludedGoogleTarget}`,
          "Google Account Skipped",
          `Skipped Google login for ${excludedGoogleTarget}`,
          excludedGoogleTarget
        );
        return false;
      }

      const targetEmail = resolveEmailForSite(flowState?.targetHost || "");
      const accountMatch = findGoogleAccountRow(targetEmail);

      if (accountMatch && accountMatch.el.dataset?.museAccountClicked !== "true") {
        if (mode === "observe") {
          accountMatch.el.dataset.museAccountClicked = "true";
          appendActivityLog(
            {
              status: "observed",
              label: accountMatch.email,
              summary: "Google account selection",
              reason: "Observe Only mode"
            },
            "observed"
          );
          return true;
        }
        if (!checkRateLimit()) return false;
        accountMatch.el.dataset.museAccountClicked = "true";
        loginCooldownUntil = Date.now() + 2200;
        await sendRuntimeMessage({
          type: "SET_TAB_LOGIN_STATE",
          patch: { stage: "awaiting_done", targetEmail: accountMatch.email }
        });
        triggerClick(accountMatch.el);
        appendActivityLog(
          {
            status: "approved",
            label: accountMatch.email,
            summary: `Selected Google account (${accountMatch.email})`
          },
          "clicks"
        );
        return true;
      }

      if (flowState?.stage === "awaiting_done") {
        const consentBtn = findGoogleConsentContinueButton();
        if (consentBtn && consentBtn.dataset?.museConsentClicked !== "true") {
          if (mode === "observe") {
            consentBtn.dataset.museConsentClicked = "true";
            appendActivityLog(
              {
                status: "observed",
                label: "Continue (Google OAuth)",
                summary: "Google OAuth consent confirmation",
                reason: "Observe Only mode"
              },
              "observed"
            );
            return true;
          }
          if (!checkRateLimit()) return false;
          consentBtn.dataset.museConsentClicked = "true";
          loginCooldownUntil = Date.now() + 2200;
          triggerClick(consentBtn);
          appendActivityLog(
            {
              status: "approved",
              label: "Continue (Google OAuth)",
              summary: "Confirmed Google sign-in consent"
            },
            "clicks"
          );
          return true;
        }
      }

      return false;
    }

    const googleBtn = findGoogleSignInButton();
    if (isLoginUrlOrScreen() || googleBtn) {
      const configuredEmail = resolveEmailForSite(HOST);
      if (!configuredEmail && !fallbackFirstAccount) {
        return false;
      }

      await sendRuntimeMessage({
        type: "SET_TAB_LOGIN_STATE",
        patch: { stage: "awaiting_google_account", targetHost: HOST }
      });

      if (
        (hookState === "take_control" || takeControlBtn) &&
        takeControlAttempts < 3 &&
        Date.now() - lastTakeControlAt > 2000
      ) {
        if (mode === "auto") {
          takeControlAttempts += 1;
          lastTakeControlAt = Date.now();
          loginCooldownUntil = Date.now() + 500;
          clickXirusControl("take_control", takeControlBtn);
          setTimeout(() => {
            if (!destroyed && mode !== "paused") scheduleScan();
          }, 550);
          return true;
        }
      }

      if (googleBtn) {
        if (mode === "observe") {
          googleBtn.dataset.museGoogleLoginClicked = "true";
          appendActivityLog(
            {
              status: "observed",
              label: "Continue with Google",
              summary: `Auto-login on ${HOST}`,
              reason: "Observe Only mode"
            },
            "observed"
          );
          return true;
        }
        if (!checkRateLimit()) return false;
        googleBtn.dataset.museGoogleLoginClicked = "true";
        loginCooldownUntil = Date.now() + 2200;
        triggerClick(googleBtn);
        appendActivityLog(
          {
            status: "approved",
            label: "Continue with Google",
            summary: `Started Google login on ${HOST}`
          },
          "clicks"
        );
        return true;
      }

      return false;
    }

    const xirusNeedsDone = hookState === "paused_done" || Boolean(doneBtn);
    if (xirusNeedsDone && (flowState || hookState === "paused_done" || doneBtn)) {
      if (doneClickAttempts >= 3 || Date.now() - lastDoneClickAt < 3500) return false;

      if (mode === "observe") {
        doneClickAttempts += 1;
        lastDoneClickAt = Date.now();
        appendActivityLog(
          {
            status: "observed",
            label: "Done (Resume)",
            summary: `Resuming session on ${HOST}`,
            reason: "Observe Only mode"
          },
          "observed"
        );
        return true;
      }

      if (!checkRateLimit()) return false;
      doneClickAttempts += 1;
      lastDoneClickAt = Date.now();
      loginCooldownUntil = Date.now() + 2000;
      await sendRuntimeMessage({ type: "SET_TAB_LOGIN_STATE", patch: null });
      clickXirusControl("done", doneBtn);
      appendActivityLog(
        {
          status: "approved",
          label: "Done (Resume)",
          summary: `Logged in & resumed on ${HOST}`
        },
        "clicks"
      );
      return true;
    }

    return false;
  }

  function isMuseCurrentlyGenerating() {
    if (!IS_MUSE_DOMAIN) return false;
    const { hookState } = getXirusBarInfo();
    if (hookState === "working") return true;

    const buttons = document.querySelectorAll("button, [role='button']");
    for (const btn of buttons) {
      if (!isVisible(btn)) continue;
      const t = norm(btn.textContent || btn.getAttribute("aria-label") || "");
      if (
        t === "stop" ||
        t === "stop generating" ||
        t === "cancel task" ||
        t === "pause"
      ) {
        return true;
      }
    }
    return false;
  }

  function hasActiveChatThread() {
    const main = document.querySelector("main") || document.body;
    if (!main) return false;
    const text = (main.innerText || "").trim();
    return text.length > 180;
  }

  function detectHardStopInLatestResponse() {
    const main = document.querySelector("main") || document.body;
    if (!main) return null;
    const raw = (main.innerText || "").trim();
    if (!raw) return null;
    const tail = norm(raw.slice(-750));

    for (const rule of HARD_STOP_PHRASES) {
      for (const pat of rule.patterns) {
        if (tail.includes(pat)) {
          return rule.key;
        }
      }
    }
    return null;
  }

  function findMuseChatComposer() {
    const candidates = document.querySelectorAll(
      "textarea, [contenteditable='true'][role='textbox'], [contenteditable='true']"
    );
    let best = null;
    let bestTop = -1;

    for (const el of candidates) {
      if (!isVisible(el)) continue;
      if (el.closest("[role='dialog'], [role='alertdialog']")) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 180 || r.height < 20) continue;
      if (r.top > bestTop) {
        bestTop = r.top;
        best = el;
      }
    }
    return best;
  }

  function getComposerValue(el) {
    if (!el) return "";
    if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
      return el.value || "";
    }
    return el.innerText || el.textContent || "";
  }

  function setComposerValue(el, text) {
    el.focus();
    if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
      const proto = el.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) {
        setter.call(el, text);
      } else {
        el.value = text;
      }
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    } else {
      try {
        document.execCommand("selectAll", false, null);
        document.execCommand("insertText", false, text);
      } catch (_) {
        el.textContent = text;
      }
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    }
  }

  function findComposerSendButton(composerEl) {
    if (!composerEl) return null;
    const scope = composerEl.closest("form") || composerEl.parentElement?.parentElement || composerEl.parentElement;
    if (!scope) return null;

    const buttons = scope.querySelectorAll("button, [role='button']");
    let fallbackBtn = null;

    for (const btn of buttons) {
      if (!isVisible(btn)) continue;
      const t = norm(btn.textContent || btn.getAttribute("aria-label") || btn.getAttribute("title") || "");
      if (
        t.includes("attach") ||
        t.includes("upload") ||
        t.includes("voice") ||
        t.includes("mic") ||
        t.includes("stop") ||
        t.includes("model")
      ) {
        continue;
      }
      if (t === "send" || t.includes("send message") || t.includes("submit") || btn.type === "submit") {
        return btn;
      }
      fallbackBtn = btn;
    }
    return fallbackBtn;
  }

  function stopAutoContinueWithReason(reason) {
    autoContinueEnabled = false;
    safeStorageSet({
      autoContinueEnabled: false,
      autoContinueStopReason: reason
    });
    appendActivityLog(
      {
        status: "blocked",
        label: "Auto-Loop Paused",
        summary: reason,
        reason: "Human check or limit reached"
      },
      "blocked"
    );
  }

  async function processAutoContinuePrompt() {
    if (!IS_MUSE_DOMAIN || !autoContinueEnabled || mode !== "auto") return false;
    if (autoContinueSending) return false;

    const now = Date.now();
    if (isMuseCurrentlyGenerating()) {
      lastMuseActivityAt = now;
      return false;
    }

    const idleMs = autoContinueIdleSec * 1000;
    if (now - lastMuseActivityAt < idleMs) return false;
    if (now - lastAutoPromptSentAt < Math.max(12000, idleMs)) return false;

    if (!hasActiveChatThread()) return false;

    const composer = findMuseChatComposer();
    if (!composer) return false;

    if (getComposerValue(composer).trim().length > 0) {
      lastMuseActivityAt = now;
      return false;
    }

    if (autoContinueCount >= autoContinueMaxTurns) {
      stopAutoContinueWithReason(`Reached max ${autoContinueMaxTurns} auto-continue prompts`);
      return false;
    }

    const hardStop = detectHardStopInLatestResponse();
    if (hardStop) {
      stopAutoContinueWithReason(hardStop);
      return false;
    }

    if (maxTabsGuard > 0) {
      const ctx = await sendRuntimeMessage({ type: "GET_MUSE_CONTEXT" });
      if (ctx && typeof ctx.totalOpenTabs === "number" && ctx.totalOpenTabs > maxTabsGuard) {
        stopAutoContinueWithReason(`Tab guard: ${ctx.totalOpenTabs}/${maxTabsGuard} tabs open`);
        return false;
      }
    }

    if (!checkRateLimit()) return false;

    autoContinueSending = true;
    const finalPrompt = autoContinueGoalAnchor
      ? `[Active Goal: ${autoContinueGoalAnchor}] ${autoContinuePrompt}`
      : autoContinuePrompt;

    try {
      setComposerValue(composer, finalPrompt);
      await new Promise((r) => setTimeout(r, 260));

      const sendBtn = findComposerSendButton(composer);
      if (sendBtn && isVisible(sendBtn)) {
        triggerClick(sendBtn);
      } else {
        composer.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            code: "Enter",
            keyCode: 13,
            which: 13,
            bubbles: true
          })
        );
      }

      const nextCount = autoContinueCount + 1;
      autoContinueCount = nextCount;
      lastAutoPromptSentAt = Date.now();
      lastMuseActivityAt = Date.now();

      safeStorageSet({
        autoContinueCount: nextCount,
        autoContinueStopReason: ""
      });

      appendActivityLog(
        {
          status: "approved",
          label: `Auto-Loop (${nextCount}/${autoContinueMaxTurns})`,
          summary: cleanDisplay(finalPrompt, 68)
        },
        "clicks"
      );
      return true;
    } finally {
      autoContinueSending = false;
    }
  }

  function isBluePrimaryButton(el) {
    if (!el) return false;
    try {
      const style = getComputedStyle(el);
      const bg = style.backgroundColor || "";
      const m = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
      if (!m) return false;
      const r = parseInt(m[1], 10);
      const g = parseInt(m[2], 10);
      const b = parseInt(m[3], 10);
      const a = m[4] !== undefined ? parseFloat(m[4]) : 1;
      if (a < 0.5) return false;
      return b >= 135 && b - r >= 35 && b - g >= 15;
    } catch (_) {
      return false;
    }
  }

  function getCardContainer(el) {
    if (!el) return null;
    const explicit = el.closest(
      '[data-testid*="approval"], [data-testid*="hatch"], [role="dialog"], [role="alertdialog"], article, section'
    );
    if (explicit) return explicit;

    let cur = el.parentElement;
    let depth = 0;
    while (cur && depth < 6) {
      const txt = norm(cur.textContent || "");
      if (
        txt.length > 0 &&
        txt.length < 1500 &&
        (txt.includes("deny") ||
          txt.includes("don't send") ||
          txt.includes("dont send") ||
          txt.includes("decline") ||
          txt.includes("cancel") ||
          txt.includes("xirus") ||
          txt.includes("wants to"))
      ) {
        return cur;
      }
      cur = cur.parentElement;
      depth++;
    }
    return el.parentElement;
  }

  function hasNegativeSiblingInCard(el, card) {
    const scope = card || el?.parentElement?.parentElement || el?.parentElement;
    if (!scope) return false;
    const controls = scope.querySelectorAll("button, [role='button'], div, span");
    for (const c of controls) {
      if (c === el || c.contains(el) || el.contains(c)) continue;
      const t = norm(c.textContent || c.getAttribute("aria-label") || "");
      if (t && t.length <= 28 && NEGATIVE_SIBLING_LABELS.includes(t)) {
        return true;
      }
    }
    return false;
  }

  function isInsideInputComposer(el) {
    if (!el) return false;
    const formOrFooter = el.closest("form, footer");
    if (formOrFooter) {
      if (formOrFooter.querySelector("textarea, input[type='text'], [contenteditable='true']")) {
        return true;
      }
    }
    let cur = el.parentElement;
    let depth = 0;
    while (cur && depth < 4) {
      if (cur.querySelector("textarea, [contenteditable='true']")) {
        return true;
      }
      cur = cur.parentElement;
      depth++;
    }
    return false;
  }

  function extractCardSummary(card) {
    if (!card) return "Muse permission prompt";
    const raw = (card.innerText || card.textContent || "").trim();
    if (!raw) return "Muse permission prompt";

    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 2);

    for (let i = 0; i < lines.length; i++) {
      const low = lines[i].toLowerCase();
      if (low === "action" && lines[i + 1]) {
        return cleanDisplay(lines[i + 1], 68);
      }
      if (low.startsWith("action:") || low.startsWith("action ")) {
        const rest = lines[i].replace(/^action:?\s*/i, "").trim();
        if (rest) return cleanDisplay(rest, 68);
      }
    }

    for (const line of lines) {
      const low = line.toLowerCase();
      if (
        low === "allow" ||
        low === "always allow" ||
        low === "always allow for this recipient" ||
        low === "send" ||
        low === "don't send" ||
        low === "deny" ||
        low === "needs review" ||
        low === "needs approval"
      ) {
        continue;
      }
      return cleanDisplay(line, 68);
    }

    return "Muse permission prompt";
  }

  function findMatchedDenyKeyword(card) {
    if (!safetyGuardEnabled || !card || denyKeywords.length === 0) return null;
    const cardText = norm(card.innerText || card.textContent || "");
    if (!cardText) return null;

    for (const kw of denyKeywords) {
      if (!kw) continue;
      if (cardText.includes(kw)) {
        return kw;
      }
    }
    return null;
  }

  function isInRightSidebar(el) {
    const rect = el.getBoundingClientRect();
    return window.innerWidth > 900 && rect.left > window.innerWidth * 0.72;
  }

  function isMuseApprovalContext(el, card, priority, normalizedLabel, isBlue) {
    if (isInsideInputComposer(el)) return false;

    const isSendLike =
      normalizedLabel === "send" ||
      normalizedLabel === "send message" ||
      normalizedLabel === "send now" ||
      normalizedLabel === "always send" ||
      normalizedLabel === "yes, send";

    if (isSendLike && !includeSendActions) {
      return false;
    }

    const hasNegSibling = hasNegativeSiblingInCard(el, card);
    const cardTxt = norm((card && card.textContent) || "");
    const hasMuseCardPhrases =
      cardTxt.length < 1500 &&
      (cardTxt.includes("xirus") ||
        cardTxt.includes("muse") ||
        cardTxt.includes("needs approval") ||
        cardTxt.includes("needs review") ||
        cardTxt.includes("wants to send") ||
        cardTxt.includes("wants to ") ||
        cardTxt.includes("always allow for this recipient") ||
        cardTxt.includes("recipient:"));

    if (IS_MUSE_DOMAIN) {
      if (priority === 3) {
        return hasNegSibling || hasMuseCardPhrases || isInRightSidebar(el);
      }
      if (isSendLike || isBlue) {
        return hasNegSibling || hasMuseCardPhrases || isInRightSidebar(el);
      }
      return true;
    }

    if (!allSitesMode) return false;

    if (
      priority === 1 &&
      (normalizedLabel === "always allow for this recipient" ||
        normalizedLabel === "allow always")
    ) {
      return true;
    }

    const rootNode = el.getRootNode();
    if (rootNode && rootNode.host) {
      const hostInfo = `${rootNode.host.tagName || ""} ${rootNode.host.id || ""} ${String(
        rootNode.host.className || ""
      )}`.toLowerCase();
      if (hostInfo.includes("muse") || hostInfo.includes("xirus")) {
        return true;
      }
    }

    if (hasMuseCardPhrases) return true;
    if (hasNegSibling && (normalizedLabel.startsWith("allow") || isSendLike)) {
      return true;
    }

    let cur = el.parentElement;
    let depth = 0;
    while (cur && depth < 8) {
      const idClass = `${cur.id || ""} ${String(cur.className || "")}`.toLowerCase();
      if (idClass.includes("muse") || idClass.includes("xirus") || idClass.includes("approval")) {
        return true;
      }
      cur = cur.parentElement;
      depth++;
    }

    return false;
  }

  function getAllowPriority(el, rawText) {
    if (!el || !autoAllowEnabled) return { priority: 0, isBlue: false };

    if (el.hasAttribute("aria-expanded")) return { priority: 0, isBlue: false };
    if (el.querySelector("p, h1, h2, h3, h4, h5, h6, ul, ol, table, form, article, section")) {
      return { priority: 0, isBlue: false };
    }

    const t = norm(rawText);
    if (!t || t.length > 80 || t.endsWith("?") || t.endsWith(".")) {
      return { priority: 0, isBlue: false };
    }
    if (NEGATIVE_SIBLING_LABELS.includes(t) || NEGATIVE_PREFIX_RE.test(t) || NEVER_CLICK_LABEL_RE.test(t)) {
      return { priority: 0, isBlue: false };
    }
    const isCustomAllow = customAllowWords.includes(t);
    if (!isCustomAllow && EXCLUDED_BLUE_LABELS.includes(t)) {
      return { priority: 0, isBlue: false };
    }

    const isBlue = isBluePrimaryButton(el);
    const card = getCardContainer(el);
    let priority = 0;

    if (
      t === "always allow" ||
      t === "allow always" ||
      t === "always allow for this recipient" ||
      t === "always send" ||
      t === "always approve" ||
      /^always\s+allow(\s+(this|for\s+all|for\s+this\s+[\w-]+|for\s+[\w@.-]+))?$/.test(t) ||
      /^allow\s+always(\s+(this|for\s+all|for\s+this\s+[\w-]+|for\s+[\w@.-]+))?$/.test(t) ||
      /^always\s+(allow|send|approve)\b/.test(t) ||
      /^allow\s+always\b/.test(t)
    ) {
      priority = 1;
    } else if (
      /^(allow|allow\s+once|allow\s+this\s+time|allow\s+for\s+(this\s+)?session|allow\s+access|send|send\s+message|send\s+now|approve|confirm|yes,\s*allow|yes,\s*send)$/.test(t)
    ) {
      priority = 2;
    } else if (isCustomAllow && t.length <= 28) {
      priority = 3;
    } else if (blueButtonsMode && isBlue && t.length <= 28) {
      if (hasNegativeSiblingInCard(el, card)) {
        priority = 2;
      }
    }

    if (priority === 0) return { priority: 0, isBlue };
    const ok = isMuseApprovalContext(el, card, priority, t, isBlue);
    return { priority: ok ? priority : 0, isBlue };
  }

  function isClickableElement(el) {
    if (
      el.matches(
        "button, [role='button'], [role='menuitem'], [role='option'], a, input[type='button'], input[type='submit']"
      )
    ) {
      return true;
    }
    const style = getComputedStyle(el);
    return style.cursor === "pointer";
  }

  function collectCandidates(root, list, visitedRoots) {
    if (!root || visitedRoots.has(root)) return;
    visitedRoots.add(root);

    try {
      const matchedEls = new Set();

      const semanticBtns = root.querySelectorAll(
        "button, [role='button'], [role='menuitem'], [role='option'], a, input[type='button'], input[type='submit']"
      );
      for (const el of semanticBtns) {
        if (el.dataset && el.dataset.autoAllowClicked === "done") continue;
        const attempts = parseInt(el.dataset?.autoAllowAttempts || "0", 10);
        if (attempts >= MAX_RETRIES_PER_BUTTON) continue;

        const label =
          el.textContent ||
          el.value ||
          el.getAttribute("aria-label") ||
          "";
        const { priority, isBlue } = getAllowPriority(el, label);
        if (priority > 0 && isVisible(el)) {
          matchedEls.add(el);
          list.push({
            el,
            priority,
            isBlue: isBlue ? 0 : 1,
            sidebar: isInRightSidebar(el) ? 1 : 0,
            label: norm(label)
          });
        }
      }

      const customPills = root.querySelectorAll("div, span");
      for (const el of customPills) {
        if (el.dataset && el.dataset.autoAllowClicked === "done") continue;
        const attempts = parseInt(el.dataset?.autoAllowAttempts || "0", 10);
        if (attempts >= MAX_RETRIES_PER_BUTTON) continue;

        let hasMatchedAncestor = false;
        let p = el.parentElement;
        while (p) {
          if (matchedEls.has(p)) {
            hasMatchedAncestor = true;
            break;
          }
          p = p.parentElement;
        }
        if (hasMatchedAncestor) continue;

        const label = el.textContent || el.getAttribute("aria-label") || "";
        const { priority, isBlue } = getAllowPriority(el, label);
        if (priority > 0 && isVisible(el) && isClickableElement(el)) {
          matchedEls.add(el);
          list.push({
            el,
            priority,
            isBlue: isBlue ? 0 : 1,
            sidebar: isInRightSidebar(el) ? 1 : 0,
            label: norm(label)
          });
        }
      }

      const all = root.querySelectorAll("*");
      for (const node of all) {
        if (node.shadowRoot) {
          collectCandidates(node.shadowRoot, list, visitedRoots);
        }
      }
    } catch (_) {}
  }

  function pickBestCandidate() {
    const candidates = [];
    const visited = new Set();
    collectCandidates(document, candidates, visited);

    document.querySelectorAll("iframe").forEach((frame) => {
      try {
        if (frame.contentDocument) {
          collectCandidates(frame.contentDocument, candidates, visited);
        }
      } catch (_) {}
    });

    if (candidates.length === 0) return { best: null, all: [] };

    candidates.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if (a.isBlue !== b.isBlue) return a.isBlue - b.isBlue;
      return a.sidebar - b.sidebar;
    });

    return { best: candidates[0], all: candidates };
  }

  function tryExpandMoreAllowOptions(card) {
    if (!card) return false;
    const triggers = card.querySelectorAll("button, [role='button']");
    for (const btn of triggers) {
      if (btn.dataset && btn.dataset.autoAllowMoreClicked === "true") continue;
      if (!isVisible(btn)) continue;
      const t = norm(btn.textContent || btn.getAttribute("aria-label") || "");
      if (
        t === "more allow options" ||
        t === "more options" ||
        t === "allow options"
      ) {
        btn.dataset.autoAllowMoreClicked = "true";
        triggerClick(btn);
        return true;
      }
    }
    return false;
  }

  function tryOpenReviewBanner() {
    if (!IS_MUSE_DOMAIN || !autoReviewBanners || !autoAllowEnabled) return false;
    if (Date.now() - lastReviewClickAt < 10000) return false;

    const buttons = document.querySelectorAll("button, [role='button']");
    for (const btn of buttons) {
      if (btn.dataset && btn.dataset.autoAllowReviewClicked === "true") continue;
      if (!isVisible(btn)) continue;
      const t = norm(btn.textContent || btn.getAttribute("aria-label") || "");
      if (t !== "review") continue;

      const banner = btn.parentElement?.parentElement || btn.parentElement;
      const bannerTxt = norm(banner?.textContent || "");
      if (
        bannerTxt.includes("needs review") ||
        bannerTxt.includes("needs approval") ||
        bannerTxt.includes("waiting for approval") ||
        bannerTxt.includes("side chat") ||
        bannerTxt.includes("scheduled")
      ) {
        btn.dataset.autoAllowReviewClicked = "true";
        lastReviewClickAt = Date.now();
        lastMuseActivityAt = Date.now();
        triggerClick(btn);
        return true;
      }
    }
    return false;
  }

  async function runIdleActions() {
    if (mode === "auto") {
      if (tryOpenReviewBanner()) return;
    }
    const handledLogin = await processLoginAndXirusResume();
    if (!handledLogin && IS_MUSE_DOMAIN) {
      await processAutoContinuePrompt();
    }
  }

  function executeBestClick() {
    if (!isContextValid() || mode === "paused") return;
    if (Date.now() < cooldownUntil) return;

    const { best: currentBest, all: currentAll } = pickBestCandidate();
    if (!currentBest || !isVisible(currentBest.el)) {
      runIdleActions();
      return;
    }

    lastMuseActivityAt = Date.now();
    const card = getCardContainer(currentBest.el);
    const summary = extractCardSummary(card);

    const matchedDeny = findMatchedDenyKeyword(card);
    if (matchedDeny) {
      currentBest.el.dataset.autoAllowClicked = "done";
      for (const item of currentAll) {
        if (item.sidebar !== currentBest.sidebar) {
          item.el.dataset.autoAllowClicked = "done";
        }
      }
      cooldownUntil = Date.now() + 1200;
      appendActivityLog(
        {
          status: "blocked",
          label: currentBest.label,
          summary,
          reason: `Matched safety rule: "${matchedDeny}"`
        },
        "blocked"
      );
      return;
    }

    if (currentBest.priority === 2 && mode === "auto") {
      const expanded = tryExpandMoreAllowOptions(card);
      if (expanded) {
        setTimeout(() => {
          if (!destroyed && mode !== "paused") scheduleScan();
        }, 350);
        return;
      }
    }

    if (mode === "observe") {
      currentBest.el.dataset.autoAllowClicked = "done";
      for (const item of currentAll) {
        if (item.sidebar !== currentBest.sidebar) {
          item.el.dataset.autoAllowClicked = "done";
        }
      }
      cooldownUntil = Date.now() + 1200;
      appendActivityLog(
        {
          status: "observed",
          label: currentBest.label,
          summary,
          reason: "Observe Only mode"
        },
        "observed"
      );
      return;
    }

    if (!checkRateLimit()) return;

    const prevAttempts = parseInt(currentBest.el.dataset?.autoAllowAttempts || "0", 10);
    currentBest.el.dataset.autoAllowAttempts = String(prevAttempts + 1);

    triggerClick(currentBest.el);

    currentBest.el.dataset.autoAllowClicked = "done";
    for (const item of currentAll) {
      if (item.sidebar !== currentBest.sidebar) {
        item.el.dataset.autoAllowClicked = "done";
      }
    }
    cooldownUntil = Date.now() + 1200;

    appendActivityLog(
      {
        status: "approved",
        label: currentBest.label,
        summary,
        priority: currentBest.priority
      },
      "clicks"
    );

    if (!document.hidden) {
      setTimeout(scheduleScan, 1300);
    }
  }

  function scheduleScan() {
    if (!isContextValid() || mode === "paused") return;
    if (Date.now() < cooldownUntil) return;

    const { best } = pickBestCandidate();
    if (!best) {
      runIdleActions();
      return;
    }

    lastMuseActivityAt = Date.now();
    const isBackground = document.hidden || document.visibilityState !== "visible";

    if (isBackground) {
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      }
      if (!microtaskQueued) {
        microtaskQueued = true;
        queueMicrotask(() => {
          microtaskQueued = false;
          executeBestClick();
        });
      }
      return;
    }

    if (pendingTimer) return;
    const wait = Math.max(200, delayMs);
    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      executeBestClick();
    }, wait);
  }

  window.__museAutoAllowPulse = () => {
    if (!destroyed && mode !== "paused") {
      scheduleScan();
    }
  };

  function onVisibilityChange() {
    if (!destroyed && mode !== "paused") {
      scheduleScan();
    }
  }
  document.addEventListener("visibilitychange", onVisibilityChange);

  const observer = new MutationObserver(() => {
    if (destroyed) return;
    if (IS_MUSE_DOMAIN && isMuseCurrentlyGenerating()) {
      lastMuseActivityAt = Date.now();
    }
    scheduleScan();
  });

  if (document.documentElement) {
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["disabled", "aria-disabled", "aria-hidden", "inert", "style", "class", "data-muse-xirus-state"]
    });
  }

  const intervalId = setInterval(() => {
    if (!isContextValid()) {
      cleanup();
      return;
    }
    if (IS_MUSE_DOMAIN && isMuseCurrentlyGenerating()) {
      lastMuseActivityAt = Date.now();
    }
    scheduleScan();
  }, 850);

  function cleanup() {
    destroyed = true;
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    clearInterval(intervalId);
    try {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    } catch (_) {}
    try {
      observer.disconnect();
    } catch (_) {}
    try {
      chrome.storage.onChanged.removeListener(onStorageChanged);
    } catch (_) {}
  }

  window.__museAutoAllowCleanup = cleanup;
  scheduleScan();
})();
