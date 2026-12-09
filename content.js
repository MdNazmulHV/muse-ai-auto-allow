// Muse AI Auto Allow v2.0.0 - Content Script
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

  const MAX_ACTIVITY_LOGS = 30;
  const MAX_RETRIES_PER_BUTTON = 3;
  const MAX_CLICKS_PER_MINUTE = 25;

  let destroyed = false;
  let mode = "auto"; // "auto" | "observe" | "paused"
  let delayMs = 1500;
  let allSitesMode = true;
  let autoReviewBanners = true;
  let safetyGuardEnabled = true;
  let denyKeywords = [...DEFAULT_DENY_KEYWORDS];

  let pendingTimer = null;
  let microtaskQueued = false;
  let cooldownUntil = 0;
  let lastReviewClickAt = 0;
  let recentClickTimestamps = [];

  const IS_MUSE_DOMAIN = /(^|\.)muse\.ai$/i.test(window.location.hostname);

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

  function applySettings(r) {
    // Migrate legacy boolean `enabled` if `mode` wasn't set yet
    if (typeof r.mode === "string") {
      mode = r.mode;
    } else if (typeof r.enabled === "boolean") {
      mode = r.enabled ? "auto" : "paused";
    } else {
      mode = "auto";
    }
    delayMs = typeof r.delayMs === "number" ? r.delayMs : 1500;
    allSitesMode = r.allSitesMode !== false;
    autoReviewBanners = r.autoReviewBanners !== false;
    safetyGuardEnabled = r.safetyGuardEnabled !== false;
    if (Array.isArray(r.denyKeywords)) {
      denyKeywords = r.denyKeywords.map((k) => norm(k)).filter(Boolean);
    }
  }

  safeStorageGet(
    {
      mode: "auto",
      enabled: true,
      delayMs: 1500,
      allSitesMode: true,
      autoReviewBanners: true,
      safetyGuardEnabled: true,
      denyKeywords: DEFAULT_DENY_KEYWORDS
    },
    (r) => {
      applySettings(r);
      if (mode !== "paused") scheduleScan();
    }
  );

  function onStorageChanged(changes, area) {
    if (area !== "local" || !isContextValid()) return;
    const patch = {};
    for (const key of Object.keys(changes)) {
      patch[key] = changes[key].newValue;
    }
    safeStorageGet(
      {
        mode: "auto",
        enabled: true,
        delayMs: 1500,
        allSitesMode: true,
        autoReviewBanners: true,
        safetyGuardEnabled: true,
        denyKeywords: DEFAULT_DENY_KEYWORDS
      },
      (r) => {
        applySettings({ ...r, ...patch });
        if (mode === "paused" && pendingTimer) {
          clearTimeout(pendingTimer);
          pendingTimer = null;
        } else if (mode !== "paused") {
          scheduleScan();
        }
      }
    );
  }

  if (isContextValid()) {
    chrome.storage.onChanged.addListener(onStorageChanged);
  }

  function norm(text) {
    return (text || "").trim().toLowerCase().replace(/\s+/g, " ");
  }

  function cleanDisplay(text, maxLen = 72) {
    const s = (text || "").trim().replace(/\s+/g, " ");
    return s.length > maxLen ? s.slice(0, maxLen - 1) + "…" : s;
  }

  // Find the nearest approval card container around a button
  function getCardContainer(el) {
    if (!el) return null;
    const explicit = el.closest(
      '[data-testid*="approval"], [data-testid*="hatch"], [role="dialog"], [role="alertdialog"], article, section'
    );
    if (explicit) return explicit;

    // Walk up up to 6 levels looking for a container that also holds a Deny/Cancel button
    let cur = el.parentElement;
    let depth = 0;
    while (cur && depth < 6) {
      const txt = norm(cur.textContent || "");
      if (
        txt.length > 0 &&
        txt.length < 1400 &&
        (txt.includes("deny") || txt.includes("decline") || txt.includes("cancel") || txt.includes("xirus"))
      ) {
        return cur;
      }
      cur = cur.parentElement;
      depth++;
    }
    return el.parentElement;
  }

  // Extract human-readable summary of what the approval card is asking to do
  function extractCardSummary(card) {
    if (!card) return "Muse tool permission";
    const raw = (card.innerText || card.textContent || "").trim();
    if (!raw) return "Muse tool permission";

    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 2);

    // Prefer specific "Action" line if present (e.g. "Action  Publish a new Facebook Page post")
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

    // Otherwise pick the first descriptive sentence/title
    for (const line of lines) {
      const low = line.toLowerCase();
      if (
        low === "allow" ||
        low === "always allow" ||
        low === "always allow for this recipient" ||
        low === "deny" ||
        low === "needs review" ||
        low === "needs approval"
      ) {
        continue;
      }
      return cleanDisplay(line, 68);
    }

    return "Muse tool permission";
  }

  // Safety Guard: Check if card text matches any blocked keyword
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

  function isMuseExtensionContext(el, priority, normalizedLabel) {
    if (IS_MUSE_DOMAIN) return true;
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

    let cur = el.parentElement;
    let depth = 0;
    while (cur && depth < 8) {
      const idClass = `${cur.id || ""} ${String(cur.className || "")}`.toLowerCase();
      if (idClass.includes("muse") || idClass.includes("xirus") || idClass.includes("approval")) {
        return true;
      }
      const txt = norm(cur.textContent || "");
      if (
        txt.length < 900 &&
        (txt.includes("xirus") ||
          txt.includes("muse from meta") ||
          txt.includes("muse ai") ||
          txt.includes("needs approval") ||
          txt.includes("needs review") ||
          txt.includes("always allow for this recipient"))
      ) {
        return true;
      }
      cur = cur.parentElement;
      depth++;
    }

    return false;
  }

  // Priority 1: Always Allow / Allow Always / Always allow for this recipient
  // Priority 2: Allow / Allow Once / Allow for Session
  // Priority 0: Ignore
  function getAllowPriority(el, rawText) {
    if (!el) return 0;

    if (el.hasAttribute("aria-expanded")) return 0;
    if (el.querySelector("p, h1, h2, h3, h4, h5, h6, ul, ol, table, form, article, section")) {
      return 0;
    }

    const t = norm(rawText);
    if (!t || t.length > 80 || t.endsWith("?") || t.endsWith(".")) return 0;

    let priority = 0;
    if (
      t === "always allow" ||
      t === "allow always" ||
      t === "always allow for this recipient" ||
      /^always\s+allow(\s+(this|for\s+all|for\s+this\s+[\w-]+|for\s+[\w@.-]+))?$/.test(t) ||
      /^allow\s+always(\s+(this|for\s+all|for\s+this\s+[\w-]+|for\s+[\w@.-]+))?$/.test(t) ||
      /^always\s+allow\b/.test(t) ||
      /^allow\s+always\b/.test(t)
    ) {
      priority = 1;
    } else if (
      /^(allow|allow\s+once|allow\s+this\s+time|allow\s+for\s+(this\s+)?session|allow\s+access)$/.test(t)
    ) {
      priority = 2;
    }

    if (priority === 0) return 0;
    return isMuseExtensionContext(el, priority, t) ? priority : 0;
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

  function isInRightSidebar(el) {
    const rect = el.getBoundingClientRect();
    return window.innerWidth > 900 && rect.left > window.innerWidth * 0.72;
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
        const priority = getAllowPriority(el, label);
        if (priority > 0 && isVisible(el)) {
          matchedEls.add(el);
          list.push({
            el,
            priority,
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
        const priority = getAllowPriority(el, label);
        if (priority > 0 && isVisible(el) && isClickableElement(el)) {
          matchedEls.add(el);
          list.push({
            el,
            priority,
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
      return a.sidebar - b.sidebar;
    });

    return { best: candidates[0], all: candidates };
  }

  // If "Always allow" isn't directly visible yet, check if the card has a
  // "More allow options" button that reveals "Always allow"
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

  // Auto-open cross-chat or scheduled-task "Review" banners on muse.ai
  function tryOpenReviewBanner() {
    if (!IS_MUSE_DOMAIN || !autoReviewBanners) return false;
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
        triggerClick(btn);
        return true;
      }
    }
    return false;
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

  function executeBestClick() {
    if (!isContextValid() || mode === "paused") return;
    if (Date.now() < cooldownUntil) return;

    const { best: currentBest, all: currentAll } = pickBestCandidate();
    if (!currentBest || !isVisible(currentBest.el)) {
      if (mode === "auto") {
        tryOpenReviewBanner();
      }
      return;
    }

    const card = getCardContainer(currentBest.el);
    const summary = extractCardSummary(card);

    // 1. Safety Guard Check (Deny-list)
    const matchedDeny = findMatchedDenyKeyword(card);
    if (matchedDeny) {
      currentBest.el.dataset.autoAllowClicked = "done";
      for (const item of currentAll) {
        if (item.sidebar !== currentBest.sidebar) {
          item.el.dataset.autoAllowClicked = "done";
        }
      }
      cooldownUntil = Date.now() + 2000;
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

    // 2. If only Priority 2 ("Allow") is visible, check if "More allow options" can reveal "Always allow"
    if (currentBest.priority === 2 && mode === "auto") {
      const expanded = tryExpandMoreAllowOptions(card);
      if (expanded) {
        setTimeout(() => {
          if (!destroyed && mode !== "paused") scheduleScan();
        }, 350);
        return;
      }
    }

    // 3. Observe-Only (Dry Run) Mode
    if (mode === "observe") {
      currentBest.el.dataset.autoAllowClicked = "done";
      for (const item of currentAll) {
        if (item.sidebar !== currentBest.sidebar) {
          item.el.dataset.autoAllowClicked = "done";
        }
      }
      cooldownUntil = Date.now() + 2000;
      appendActivityLog(
        {
          status: "observed",
          label: currentBest.label,
          summary,
          reason: "Observe Only mode (dry run)"
        },
        "observed"
      );
      return;
    }

    // 4. Circuit Breaker Rate-Limit Check
    if (!checkRateLimit()) return;

    // 5. Execute Click
    const prevAttempts = parseInt(currentBest.el.dataset?.autoAllowAttempts || "0", 10);
    currentBest.el.dataset.autoAllowAttempts = String(prevAttempts + 1);

    triggerClick(currentBest.el);

    currentBest.el.dataset.autoAllowClicked = "done";
    for (const item of currentAll) {
      if (item.sidebar !== currentBest.sidebar) {
        item.el.dataset.autoAllowClicked = "done";
      }
    }
    cooldownUntil = Date.now() + 2400;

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
      setTimeout(scheduleScan, 2500);
    }
  }

  function scheduleScan() {
    if (!isContextValid() || mode === "paused") return;
    if (Date.now() < cooldownUntil) return;

    const { best } = pickBestCandidate();
    if (!best) {
      if (mode === "auto") {
        tryOpenReviewBanner();
      }
      return;
    }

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
    if (!destroyed) scheduleScan();
  });

  if (document.documentElement) {
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["disabled", "aria-disabled", "aria-hidden", "inert", "style", "class"]
    });
  }

  const intervalId = setInterval(() => {
    if (!isContextValid()) {
      cleanup();
      return;
    }
    scheduleScan();
  }, 1000);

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
