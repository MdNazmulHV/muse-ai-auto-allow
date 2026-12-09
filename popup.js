const toggleBtn = document.getElementById("toggle");
const badgeEl = document.getElementById("badge");
const delaySelect = document.getElementById("delay");
const clicksEl = document.getElementById("clicks");
const lastActionEl = document.getElementById("lastAction");
const resetBtn = document.getElementById("reset");

function render(state) {
  const enabled = state.enabled !== false;
  const clicks = state.clicks || 0;
  const lastAction = state.lastAction || "";
  const delayMs = typeof state.delayMs === "number" ? state.delayMs : 1500;

  toggleBtn.textContent = enabled ? "Turn Off" : "Turn On";
  toggleBtn.classList.toggle("off", !enabled);

  badgeEl.textContent = enabled ? "Active" : "Paused";
  badgeEl.classList.toggle("off", !enabled);

  delaySelect.value = String(delayMs);
  clicksEl.textContent = String(clicks);
  lastActionEl.textContent = lastAction
    ? `Last action: "${lastAction}"`
    : "Last action: None yet";
}

function loadState() {
  chrome.storage.local.get(
    { enabled: true, clicks: 0, lastAction: "", delayMs: 1500 },
    render
  );
}

toggleBtn.addEventListener("click", () => {
  chrome.storage.local.get({ enabled: true }, (r) => {
    chrome.storage.local.set({ enabled: !(r.enabled !== false) }, loadState);
  });
});

delaySelect.addEventListener("change", () => {
  const val = Number(delaySelect.value) || 1500;
  chrome.storage.local.set({ delayMs: val }, loadState);
});

resetBtn.addEventListener("click", () => {
  chrome.storage.local.set({ clicks: 0, lastAction: "" }, loadState);
});

chrome.storage.onChanged.addListener(loadState);
loadState();
