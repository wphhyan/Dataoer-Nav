import { cleanAddress, markdown, siteBase, storedSites, targetUrl } from './links.js';

const el = id => document.getElementById(id);
const msg = key => chrome.i18n.getMessage(key);
document.documentElement.lang = chrome.i18n.getUILanguage();
document.title = msg('name');
document.querySelectorAll('[data-msg]').forEach(node => { node.textContent = msg(node.dataset.msg); });
const status = key => { el('status').textContent = msg(key); };
el('nickname').placeholder = msg('nickname');
el('nickname').setAttribute('aria-label', msg('nickname'));
let names = {};
let sites = [];
let tab;

function render() {
  el('saved').hidden = !sites.length;
  el('sites').replaceChildren(...sites.map(site => new Option(names[site] ? names[site] + ' · ' + site : site, site)));
  el('save-current').disabled = !sites.length || !tab;
  el('copy').disabled = !tab;
}

async function update(next, nickname) {
  const unique = [...new Set(next)];
  const nextNames = Object.fromEntries(unique.filter(site => names[site]).map(site => [site, names[site]]));
  if (nickname) nextNames[unique[0]] = nickname;
  await chrome.storage.local.set({ sites: unique, siteUrl: unique[0] || '', names: nextNames });
  names = nextNames;
  sites = unique;
  render();
}

el('save-site').onclick = async () => {
  try {
    const site = siteBase(el('site-url').value);
    await update([site, ...sites], el('nickname').value.trim());
    el('nickname').value = '';
    el('site-url').value = '';
    status('saved');
  } catch { status('invalid'); }
};
el('sites').onchange = () => update([el('sites').value, ...sites]).catch(() => { render(); status('failed'); });
el('remove').onclick = () => {
  if (confirm(msg('confirm') + ' ' + sites[0])) update(sites.slice(1)).catch(() => status('failed'));
};
el('save-current').onclick = async () => {
  try {
    await chrome.tabs.create({ url: targetUrl(sites[0], tab) });
    window.close();
  } catch { status('failed'); }
};
el('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(markdown(tab)); status('copied'); }
  catch { status('failed'); }
};

try {
  const saved = await chrome.storage.local.get(['siteUrl', 'sites', 'names']);
  sites = storedSites(saved);
  names = saved.names || {};
  const [current] = await chrome.tabs.query({ active: true, currentWindow: true });
  el('preview').textContent = cleanAddress(current.url);
  tab = current;
} catch { status('unsupported'); }
render();
