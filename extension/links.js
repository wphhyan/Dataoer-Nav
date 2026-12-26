const discard = /^(?:utm_.*|fbclid|gclid|dclid|msclkid|igshid|mc_cid|mc_eid|_hsenc|spm|x-amz-.*|x-goog-.*|(?:access|refresh|id|auth|csrf|session|api)[_-]?(?:key|token)|key|token|auth|authorization|bearer|secret|client_secret|session_id|auth_code|access_code|secret_key|password|passwd|pwd|code|signature|sig|session|sid|sessionid|jwt|ticket|sso|samlresponse)$/i;

export function webAddress(raw) {
  const url = new URL(raw);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw Error('invalid');
  return url;
}

export function siteBase(raw) {
  const url = webAddress(raw.trim());
  return url.origin + url.pathname.replace(/\/+$/, '');
}

export function cleanAddress(raw) {
  const url = webAddress(raw);
  // Keep the original encoding and order of the remaining query parameters.
  const filter = value => value.split('&').filter(pair => {
    const key = new URLSearchParams(pair).keys().next().value;
    return key && !discard.test(key);
  }).join('&');
  url.search = filter(url.search.slice(1));
  const fragment = url.hash.slice(1);
  if (new URLSearchParams(fragment).get('nav_capture') === '1') throw Error('nested capture');
  if (fragment.includes('?')) {
    const pos = fragment.indexOf('?');
    const query = filter(fragment.slice(pos + 1));
    url.hash = fragment.slice(0, pos) + (query ? '?' + query : '');
  } else if (fragment.includes('=')) url.hash = filter(fragment);
  return url.href;
}

export function targetUrl(site, tab) {
  const page = cleanAddress(tab.url);
  const target = new URL(siteBase(site) + '/');
  // Fragments stay in the browser and are removed when the form opens.
  target.hash = new URLSearchParams({ nav_capture: '1', add_url: page, add_title: (tab.title || '').slice(0, 300) }).toString();
  return target.href;
}

export function markdown(tab) {
  const title = (tab.title || 'Link').replace(/[\r\n]+/g, ' ').replace(/[\\[\]]/g, '\\$&');
  return '[' + title + '](<' + cleanAddress(tab.url) + '>)';
}

export function storedSites(data) {
  const sites = new Set();
  for (const site of [data.siteUrl, ...(Array.isArray(data.sites) ? data.sites : [])]) {
    try { sites.add(siteBase(site)); } catch { /* Skip invalid legacy entries. */ }
  }
  return [...sites];
}
