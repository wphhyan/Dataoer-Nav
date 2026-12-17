const siteUrlInput = document.getElementById('site-url');
const saveSiteButton = document.getElementById('save-site');
const saveCurrentButton = document.getElementById('save-current');
const statusNode = document.getElementById('status');

function normalizeSiteBase(rawValue) {
  const parsed = new URL(rawValue.trim());
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('仅支持 http:// 或 https:// 地址');
  }
  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${normalizedPath}`;
}

function setStatus(message) {
  statusNode.textContent = message;
  statusNode.dataset.tone = message.startsWith('已') ? 'success' : 'info';
}

async function loadSiteUrl() {
  const stored = await chrome.storage.local.get('siteUrl');
  const siteUrl = typeof stored.siteUrl === 'string' ? stored.siteUrl : '';
  siteUrlInput.value = siteUrl;
  saveCurrentButton.disabled = !siteUrl;
}

saveSiteButton.addEventListener('click', async () => {
  try {
    const siteUrl = normalizeSiteBase(siteUrlInput.value);
    await chrome.storage.local.set({ siteUrl });
    siteUrlInput.value = siteUrl;
    saveCurrentButton.disabled = false;
    setStatus('已保存站点地址');
  } catch {
    saveCurrentButton.disabled = true;
    setStatus('请填写有效的 http:// 或 https:// 站点地址');
  }
});

saveCurrentButton.addEventListener('click', async () => {
  try {
    const siteUrl = normalizeSiteBase(siteUrlInput.value);
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const currentTab = tabs[0];
    if (!currentTab?.url || !/^https?:\/\//i.test(currentTab.url)) {
      setStatus('当前标签页不是可保存的网页');
      return;
    }
    const target = new URL(`${siteUrl}/`);
    target.searchParams.set('add_url', currentTab.url);
    target.searchParams.set('add_title', currentTab.title || '');
    await chrome.tabs.create({ url: target.toString() });
    window.close();
  } catch {
    setStatus('无法打开保存页面，请检查站点地址');
  }
});

void loadSiteUrl();
