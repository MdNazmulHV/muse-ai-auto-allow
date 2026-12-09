// Muse AI Auto Allow v1.3.0 - Service Worker
async function injectIntoMuseTabs() {
  try {
    const tabs = await chrome.tabs.query({
      url: ["*://muse.ai/*", "*://*.muse.ai/*"]
    });
    for (const tab of tabs) {
      if (!tab.id || tab.discarded) continue;
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: true },
          files: ["content.js"]
        });
      } catch (_) {
        // Ignore restricted/unready subframes
      }
    }
  } catch (_) {}
}

chrome.runtime.onInstalled.addListener(() => {
  injectIntoMuseTabs();
});

chrome.runtime.onStartup.addListener(() => {
  injectIntoMuseTabs();
});
