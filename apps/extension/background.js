// Minimal Manifest V3 service worker — zero stealth listeners, zero background capture.
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({ recording: false });
});
