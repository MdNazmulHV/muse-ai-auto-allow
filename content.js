// Muse AI Auto Allow v1.4.0 - Content Script
(() => {
  // Cleanly tear down any previous instance upon extension reload/re-injection
  if (typeof window.__museAutoAllowCleanup === "function") {
    try {
      window.__museAutoAllowCleanup();
    } catch (_) {}
  }

  let destroyed = false;
  let enabled = true;
  let delayMs = 1500;
  let pendingTimer = null;
  let cooldownUntil = 0;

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

  safeStorageGet({ enabled: true, delayMs: 1500 }, (r) => {
    enabled = r.enabled !== false;
    delayMs = typeof r.delayMs === "number" ? r.delayMs : 1500;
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
  }

  if (isContextValid()) {
    chrome.storage.onChanged.addListener(onStorageChanged);
  }

  function norm(text) {
    return (text || "").trim().toLowerCase().replace(/\s+/g, " ");
  }

  // Priority 1: Always Allow / Allow Always / Always allow for this recipient (and scoped variants)
  // Priority 2: Allow / Allow Once / Allow for Session
  // Priority 0: Non-matching, question, or collapsible header
  function getAllowPriority(el, rawText) {
    if (!el) return 0;

    // Reject accordion/collapsible headers (e.g. "Allow XIRUS to create, edit...?")
    if (el.hasAttribute("aria-expanded")) return 0;
    if (el.querySelector("p, h1, h2, h3, h4, h5, h6, ul, ol, table, form, article, section")) {
      return 0;
    }

    const t = norm(rawText);
    if (!t || t.length > 80 || t.endsWith("?") || t.endsWith(".")) return 0;

    // Priority 1: Any "Always allow" or "Allow always" button, including:
    // - "Always allow"
    // - "Allow always"
    // - "Always allow for this recipient"
    // - "Always allow for this page / chat / session / tool / action / integration"
    if (
      t === "always allow" ||
      t === "allow always" ||
      t === "always allow for this recipient" ||
      /^always\s+allow(\s+(this|for\s+all|for\s+this\s+[\w-]+|for\s+[\w@.-]+))?$/.test(t) ||
      /^allow\s+always(\s+(this|for\s+all|for\s+this\s+[\w-]+|for\s+[\w@.-]+))?$/.test(t) ||
      /^always\s+allow\b/.test(t) ||
      /^allow\s+always\b/.test(t)
    ) {
      return 1;
    }

    // Priority 2: Standard single/session Allow
    if (
      /^(allow|allow\s+once|allow\s+this\s+time|allow\s+for\s+(this\s+)?session|allow\s+access)$/.test(t)
    ) {
      return 2;
    }

    return 0;
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.disabled || el.getAttribute("aria-disabled") === "true") return false;
    if (el.closest("[inert], [aria-hidden='true']")) return false;

    const rect = el.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return false;

    const style = getComputedStyle(el);
    return (
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      parseFloat(style.opacity || "1") > 0.05
    );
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

      // Pass 1: Standard semantic buttons & menu controls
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

      // Pass 2: Custom React pill buttons rendered as clickable <div> or <span>
      const customPills = root.querySelectorAll("div, span");
      for (const el of customPills) {
        if (el.dataset && el.dataset.autoAllowClicked === "done") continue;
        // Skip if inside an already-matched button/container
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

      // Traverse Shadow DOM roots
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

    // Sort: Priority 1 ("Always allow" / "Always allow for this recipient") before Priority 2 ("Allow"),
    // then Main Chat card (sidebar=0) before Right "Needs review" drawer (sidebar=1)
    candidates.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.sidebar - b.sidebar;
    });

    return { best: candidates[0], all: candidates };
  }

  function triggerClick(el) {
    try {
      el.scrollIntoView({ block: "nearest" });
      el.focus({ preventScroll: true });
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

  function scheduleScan() {
    if (!isContextValid() || !enabled || pendingTimer) return;
    if (Date.now() < cooldownUntil) return;

    const { best } = pickBestCandidate();
    if (!best) return;

    const wait = Math.max(250, delayMs);
    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      if (!isContextValid() || !enabled) return;
      if (Date.now() < cooldownUntil) return;

      // Re-evaluate right before clicking so if "Always allow for this recipient" mounted
      // slightly after "Allow", we pick the Priority 1 persistent option
      const { best: currentBest, all: currentAll } = pickBestCandidate();
      if (!currentBest || !isVisible(currentBest.el)) return;

      triggerClick(currentBest.el);

      // Mark clicked button + mirrored sidebar controls as handled for 2.8s
      currentBest.el.dataset.autoAllowClicked = "done";
      for (const item of currentAll) {
        if (item.sidebar !== currentBest.sidebar) {
          item.el.dataset.autoAllowClicked = "done";
        }
      }
      cooldownUntil = Date.now() + 2800;

      safeStorageGet({ clicks: 0 }, (r) => {
        safeStorageSet({
          clicks: (r.clicks || 0) + 1,
          lastAction: currentBest.label,
          lastClickAt: Date.now()
        });
      });

      setTimeout(scheduleScan, 2900);
    }, wait);
  }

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
      observer.disconnect();
    } catch (_) {}
    try {
      chrome.storage.onChanged.removeListener(onStorageChanged);
    } catch (_) {}
  }

  window.__museAutoAllowCleanup = cleanup;
  scheduleScan();
})();
