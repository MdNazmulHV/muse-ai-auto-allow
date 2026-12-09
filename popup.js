const toggleBtn = document.getElementById("toggle");
const badgeEl = document.getElementById("badge");
const delaySelect = document.getElementById("delay");
const allSitesCheckbox = document.getElementById("allSites");
const clicksEl = document.getElementById("clicks");
const lastActionEl = document.getElementById("lastAction");
const resetBtn = document.getElementById("reset");
const updateBanner = document.getElementById("updateBanner");
const updateTitle = document.getElementById("updateTitle");
const downloadZipLink = document.getElementById("downloadZipLink");
const openRepoLink = document.getElementById("openRepoLink");
const ghStatus = document.getElementById("ghStatus");
const checkUpdateBtn = document.getElementById("checkUpdate");

const localManifestVersion = chrome.runtime.getManifest().version;

function render(state) {
  const enabled = state.enabled !== false;
  const clicks = state.clicks || 0;
  const lastAction = state.lastAction || "";
  const delayMs = typeof state.delayMs === "number" ? state.delayMs : 1500;
  const allSitesMode = state.allSitesMode !== false;

  toggleBtn.textContent = enabled ? "Turn Off" : "Turn On";
  toggleBtn.classList.toggle("off", !enabled);

  badgeEl.textContent = enabled ? "Active" : "Paused";
  badgeEl.classList.toggle("off", !enabled);

  delaySelect.value = String(delayMs);
  allSitesCheckbox.checked = allSitesMode;
  clicksEl.textContent = String(clicks);
  lastActionEl.textContent = lastAction
    ? `Last action: "${lastAction}"`
    : "Last action: None yet";

  if (state.zipDownloadUrl) downloadZipLink.href = state.zipDownloadUrl;
  if (state.repoUrl) openRepoLink.href = state.repoUrl;

  if (state.hasUpdate && state.remoteVersion) {
    updateBanner.classList.add("show");
    updateTitle.textContent = `Update v${state.remoteVersion} ready (current v${localManifestVersion})`;
    ghStatus.textContent = `v${localManifestVersion} → v${state.remoteVersion} available`;
  } else {
    updateBanner.classList.remove("show");
    if (state.updateCheckError) {
      ghStatus.textContent = `v${localManifestVersion} · Offline / check failed`;
    } else if (state.remoteVersion) {
      ghStatus.textContent = `v${localManifestVersion} · Up to date`;
    } else {
      ghStatus.textContent = `v${localManifestVersion} · Connected`;
    }
  }
}

function loadState() {
  chrome.storage.local.get(
    {
      enabled: true,
      clicks: 0,
      lastAction: "",
      delayMs: 1500,
      allSitesMode: true,
      hasUpdate: false,
      remoteVersion: "",
      updateCheckError: "",
      repoUrl: "https://github.com/mdnazmulhv-xirus/muse-ai-auto-allow",
      zipDownloadUrl: "https://github.com/mdnazmulhv-xirus/muse-ai-auto-allow/archive/refs/heads/main.zip"
    },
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

allSitesCheckbox.addEventListener("change", () => {
  chrome.storage.local.set({ allSitesMode: allSitesCheckbox.checked }, loadState);
});

resetBtn.addEventListener("click", () => {
  chrome.storage.local.set({ clicks: 0, lastAction: "" }, loadState);
});

checkUpdateBtn.addEventListener("click", () => {
  checkUpdateBtn.disabled = true;
  checkUpdateBtn.textContent = "Checking...";
  chrome.runtime.sendMessage({ type: "CHECK_GITHUB_UPDATE" }, () => {
    checkUpdateBtn.disabled = false;
    checkUpdateBtn.textContent = "Sync Check";
    loadState();
  });
});

chrome.storage.onChanged.addListener(loadState);
loadState();
