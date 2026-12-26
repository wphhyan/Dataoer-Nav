import { targetUrl, markdown, storedSites } from './links.js';

const menuId = 'copy-markdown';
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => chrome.contextMenus.create({
    id: menuId, title: chrome.i18n.getMessage('copy'), contexts: ['page', 'link'],
    documentUrlPatterns: ['https://*/*', 'http://*/*']
  }));
});

async function badge(ok) {
  await chrome.action.setBadgeText({ text: ok ? '✓' : '!' });
  setTimeout(() => chrome.action.setBadgeText({ text: '' }), 2200);
}

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'capture') return;
  try {
    const [site] = storedSites(await chrome.storage.local.get(['sites', 'siteUrl']));
    if (!site) {
      await chrome.tabs.create({ url: chrome.runtime.getURL('popup.html') });
      return;
    }
    const current = tab?.url ? tab : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
    await chrome.tabs.create({ url: targetUrl(site, current) });
  } catch { await badge(false); }
});

let pending = Promise.resolve();
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== menuId) return;
  pending = pending.then(async () => {
    const text = markdown(info.linkUrl ? { url: info.linkUrl, title: info.selectionText || new URL(info.linkUrl).hostname } : tab);
    await chrome.offscreen.createDocument({
      url: 'clipboard.html', reasons: ['CLIPBOARD'], justification: chrome.i18n.getMessage('copy')
    });
    try {
      const ok = await chrome.runtime.sendMessage({ type: 'copy', text });
      await badge(ok === true);
    } finally { await chrome.offscreen.closeDocument(); }
  }).catch(() => badge(false));
});
