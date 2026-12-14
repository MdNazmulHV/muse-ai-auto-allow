// Muse Pilot v2.5.0 - MAIN World Shadow DOM Hook
(() => {
  if (window.__museShadowHookInstalled) return;
  window.__museShadowHookInstalled = true;

  const trackedRoots = new Set();
  const origAttachShadow = Element.prototype.attachShadow;

  Element.prototype.attachShadow = function (init) {
    const sr = origAttachShadow.call(this, init);
    try {
      trackedRoots.add(sr);
    } catch (_) {}
    return sr;
  };

  function norm(t) {
    return (t || "").trim().toLowerCase().replace(/\s+/g, " ");
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity || "1") <= 0.05) {
      return false;
    }
    const r = el.getBoundingClientRect();
    return r.width >= 4 && r.height >= 4;
  }

  function fullClick(el) {
    try {
      const r = el.getBoundingClientRect();
      const opts = {
        view: window,
        bubbles: true,
        cancelable: true,
        clientX: r.left + r.width / 2,
        clientY: r.top + r.height / 2,
        buttons: 1
      };
      el.dispatchEvent(new PointerEvent("pointerdown", opts));
      el.dispatchEvent(new MouseEvent("mousedown", opts));
      el.dispatchEvent(new PointerEvent("pointerup", opts));
      el.dispatchEvent(new MouseEvent("mouseup", opts));
      el.click();
      return true;
    } catch (_) {
      try {
        el.click();
        return true;
      } catch (__) {
        return false;
      }
    }
  }

  function gatherAllRoots() {
    const list = [document];
    const visited = new Set([document]);

    function walk(root) {
      if (!root) return;
      try {
        const all = root.querySelectorAll("*");
        for (const el of all) {
          if (el.shadowRoot && !visited.has(el.shadowRoot)) {
            visited.add(el.shadowRoot);
            list.push(el.shadowRoot);
            walk(el.shadowRoot);
          }
        }
      } catch (_) {}
    }

    walk(document);
    for (const sr of trackedRoots) {
      if (sr && sr.host && sr.host.isConnected && !visited.has(sr)) {
        visited.add(sr);
        list.push(sr);
        walk(sr);
      }
    }
    return list;
  }

  function scanXirusState() {
    const roots = gatherAllRoots();
    let hasXirus = false;
    let takeControlEl = null;
    let doneEl = null;

    for (const root of roots) {
      let nodes;
      try {
        nodes = root.querySelectorAll("button, [role='button'], div, span, a");
      } catch (_) {
        continue;
      }

      for (const el of nodes) {
        if (!isVisible(el)) continue;
        const t = norm(el.textContent || el.getAttribute("aria-label") || "");
        if (!t || t.length > 90) continue;

        if (
          t === "xirus" ||
          t.startsWith("xirus working") ||
          t.includes("xirus is paused") ||
          t.includes("you're in control")
        ) {
          hasXirus = true;
        }

        if (t === "click to take control" || t === "take control") {
          hasXirus = true;
          if (!takeControlEl) takeControlEl = el;
        }

        if (t === "done" || t === "✓ done") {
          let cur = el.parentElement;
          let depth = 0;
          while (cur && depth < 5) {
            const boxTxt = norm(cur.textContent || "");
            if (
              boxTxt.length < 160 &&
              (boxTxt.includes("xirus") || boxTxt.includes("in control") || boxTxt.includes("paused"))
            ) {
              hasXirus = true;
              doneEl = el;
              break;
            }
            cur = cur.parentElement;
            depth++;
          }
        }
      }
    }

    const rootEl = document.documentElement;
    if (rootEl) {
      let state = "";
      if (doneEl) state = "paused_done";
      else if (takeControlEl) state = "take_control";
      else if (hasXirus) state = "working";
      if (rootEl.dataset.museXirusState !== state) {
        rootEl.dataset.museXirusState = state;
      }
    }

    return { hasXirus, takeControlEl, doneEl };
  }

  document.addEventListener("MUSE_XIRUS_ACTION", (e) => {
    const action = e?.detail?.action;
    const { takeControlEl, doneEl } = scanXirusState();
    let clicked = false;

    if (action === "take_control" && takeControlEl) {
      clicked = fullClick(takeControlEl);
    } else if (action === "done" && doneEl) {
      clicked = fullClick(doneEl);
    }

    if (document.documentElement) {
      document.documentElement.dataset.museXirusActionResult = clicked
        ? `${action}:ok:${Date.now()}`
        : `${action}:miss:${Date.now()}`;
    }
  });

  setInterval(scanXirusState, 650);
})();
