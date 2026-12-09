// Muse AI Auto Allow v1.6.0 - Content Script (Background-Tab Ready + Muse from Meta Support)
(() => {
  if (typeof window.__museAutoAllowCleanup === "function") {
    try {
      window.__museAutoAllowCleanup();
    } catch (_) {}
  }

  let destroyed = false;
  let enabled = true;
  let delayMs = 1500;
  let allSitesMode = true;
  let pendingTimer = null;
  let microtaskQueued = false;
  let cooldownUntil = 0;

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

  safeStorageGet({ enabled: true, delayMs: 1500, allSitesMode: true }, (r) => {
    enabled = r.enabled !== false;
    delayMs = typeof r.delayMs === "number" ? r.delayMs : 1500;
    allSitesMode = r.allSitesMode !== false;
    if (enabled) scheduleScan();
  });

  function onStorageChanged(changes, area) {
    if (area !== "local" || !isContextValid()) return;
    if (changes.enabled) {
      enabled = changes.enabled.newValue !== false;
      if (!enabled && pendingTimer) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      } else if (enabled) {
        scheduleScan();
      }
    }
    if (changes.delayMs && typeof changes.delayMs.newValue === "number") {
      delayMs = changes.delayMs.newValue;
    }
    if (changes.allSitesMode) {
      allSitesMode = changes.allSitesMode.newValue !== false;
    }
  }

  if (isContextValid()) {
    chrome.storage.onChanged.addListener(onStorageChanged);
  }

  function norm(text) {
    return (text || "").trim().toLowerCase().replace(/\s+/g, " ");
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

    let rootNode = el.getRootNode();
    if (rootNode && rootNode.host) {
      const hostTag = (rootNode.host.tagName || "").toLowerCase();
      const hostId = (rootNode.host.id || "").toLowerCase();
      const hostClass = String(rootNode.host.className || "").toLowerCase();
      if (
        hostTag.includes("muse") ||
        hostId.includes("muse") ||
        hostClass.includes("muse") ||
        hostTag.includes("xirus") ||
        hostId.includes("xirus")
      ) {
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
  // Priority 0: Non-matching, question, or collapsible header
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

  function executeBestClick() {
    if (!isContextValid() || !enabled) return;
    if (Date.now() < cooldownUntil) return;

    const { best: currentBest, all: currentAll } = pickBestCandidate();
    if (!currentBest || !isVisible(currentBest.el)) return;

    triggerClick(currentBest.el);

    currentBest.el.dataset.autoAllowClicked = "done";
    for (const item of currentAll) {
      if (item.sidebar !== currentBest.sidebar) {
        item.el.dataset.autoAllowClicked = "done";
      }
    }
    cooldownUntil = Date.now() + 2500;

    safeStorageGet({ clicks: 0 }, (r) => {
      safeStorageSet({
        clicks: (r.clicks || 0) + 1,
        lastAction: currentBest.label,
        lastClickAt: Date.now()
      });
    });

    if (!document.hidden) {
      setTimeout(scheduleScan, 2600);
    }
  }

  function scheduleScan() {
    if (!isContextValid() || !enabled) return;
    if (Date.now() < cooldownUntil) return;

    const { best } = pickBestCandidate();
    if (!best) return;

    const isBackground = document.hidden || document.visibilityState !== "visible";

    // Bypass setTimeout throttling when tab is in background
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
    if (!destroyed && enabled) {
      scheduleScan();
    }
  };

  function onVisibilityChange() {
    if (!destroyed && enabled) {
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
