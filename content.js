// Muse AI Auto Allow v2.2.0 - Content Script (Allow + Send + Blue Primary Approval Buttons)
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

  const NEGATIVE_SIBLING_LABELS = [
    "deny",
    "don't send",
    "dont send",
    "do not send",
    "decline",
    "cancel",
    "reject",
    "skip",
    "not now"
  ];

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

  const MAX_ACTIVITY_LOGS = 30;
  const MAX_RETRIES_PER_BUTTON = 3;
  const MAX_CLICKS_PER_MINUTE = 25;

  let destroyed = false;
  let mode = "auto";
  let delayMs = 1500;
  let allSitesMode = true;
  let blueButtonsMode = true;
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
    if (typeof r.mode === "string") {
      mode = r.mode;
    } else if (typeof r.enabled === "boolean") {
      mode = r.enabled ? "auto" : "paused";
    } else {
      mode = "auto";
    }
    delayMs = typeof r.delayMs === "number" ? r.delayMs : 1500;
    allSitesMode = r.allSitesMode !== false;
    blueButtonsMode = r.blueButtonsMode !== false;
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
      blueButtonsMode: true,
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
        blueButtonsMode: true,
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

  // Detect vivid blue primary CTA buttons (e.g., Muse "Send", "Allow", "Confirm")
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
    if (!card) return "Muse tool permission";
    const raw = (card.innerText || card.textContent || "").trim();
    if (!raw) return "Muse tool permission";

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

    return "Muse tool permission";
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

  function isMuseApprovalContext(el, card, priority, normalizedLabel, isBlue) {
    if (isInsideInputComposer(el)) return false;

    const hasNegSibling = hasNegativeSiblingInCard(el, card);
    const cardTxt = norm((card && card.textContent) || "");
    const hasMuseCardPhrases =
      cardTxt.length < 1500 &&
      (cardTxt.includes("xirus") ||
        cardTxt.includes("muse from meta") ||
        cardTxt.includes("muse ai") ||
        cardTxt.includes("needs approval") ||
        cardTxt.includes("needs review") ||
        cardTxt.includes("wants to send") ||
        cardTxt.includes("wants to ") ||
        cardTxt.includes("always allow for this recipient") ||
        cardTxt.includes("recipient:"));

    if (IS_MUSE_DOMAIN) {
      // On muse.ai: allow/always-allow labels, OR Send/blue primary button inside an approval card or right sidebar
      if (
        normalizedLabel === "send" ||
        normalizedLabel === "send message" ||
        normalizedLabel === "send now" ||
        isBlue
      ) {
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
    if (hasNegSibling && (normalizedLabel.startsWith("allow") || normalizedLabel === "send")) {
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

  // Priority 1: Always Allow / Always Send / Always Approve
  // Priority 2: Allow / Send / Approve / Confirm / Blue Primary Action Button in Muse Card
  // Priority 0: Ignore
  function getAllowPriority(el, rawText) {
    if (!el) return { priority: 0, isBlue: false };

    if (el.hasAttribute("aria-expanded")) return { priority: 0, isBlue: false };
    if (el.querySelector("p, h1, h2, h3, h4, h5, h6, ul, ol, table, form, article, section")) {
      return { priority: 0, isBlue: false };
    }

    const t = norm(rawText);
    if (!t || t.length > 80 || t.endsWith("?") || t.endsWith(".")) {
      return { priority: 0, isBlue: false };
    }
    if (NEGATIVE_SIBLING_LABELS.includes(t) || EXCLUDED_BLUE_LABELS.includes(t)) {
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
    } else if (blueButtonsMode && isBlue && t.length <= 28) {
      // Blue primary action button inside a verified Muse confirmation card (e.g., Send, Allow, Post, Submit, Continue)
      if (hasNegativeSiblingInCard(el, card)) {
        priority = 2;
      }
    }

    if (priority === 0) return { priority: 0, isBlue };
    const ok = isMuseApprovalContext(el, card, priority, t, isBlue);
    return { priority: ok ? priority : 0, isBlue };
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

    // Sort: Priority 1 ("Always allow") -> Blue primary button -> Main area before right sidebar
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
          reason: "Observe Only mode (dry run)"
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
    // 1.2s cooldown allows stacked Send -> Allow cards in the same sidebar to click cleanly in sequence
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
