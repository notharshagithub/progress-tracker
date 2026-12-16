import { enabledSites, SITES_KEY, websiteHost, websitePattern } from '../sites/sites';

function scriptId(host: string) {
  return `site-${Array.from(host, char => char.charCodeAt(0).toString(16)).join('-')}`;
}

function registration(host: string): chrome.scripting.RegisteredContentScript {
  return { id: scriptId(host), matches: [websitePattern(host)], js: ['content.js'], runAt: 'document_idle' };
}

export async function enableSite(host: string, tabId?: number) {
  const pattern = websitePattern(host);
  if (!await chrome.permissions.contains({ origins: [pattern] })) {
    throw new Error('Allow access to this website before adding it.');
  }
  const script = registration(host);
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [script.id] });
  if (!registered.length) await chrome.scripting.registerContentScripts([script]);
  const hosts = await enabledSites();
  if (!hosts.includes(host)) {
    await chrome.storage.local.set({ [SITES_KEY]: [...hosts, host].sort() });
  }
  if (hosts.includes(host) && registered.length && tabId === undefined) return;
  // Dynamic registration applies on future navigations. Also enable open tabs now.
  const tabs = await chrome.tabs.query({ url: [pattern] });
  const ids = new Set(tabs.filter(tab => websiteHost(tab.url) === host).map(tab => tab.id));
  if (tabId !== undefined) ids.add(tabId);
  await Promise.allSettled([...ids].filter((id): id is number => id !== undefined).map(async id => {
    const tab = await chrome.tabs.get(id);
    if (websiteHost(tab.url) !== host) return;
    await chrome.scripting.executeScript({ target: { tabId: id }, files: ['content.js'] });
  }));
}

export async function removeSite(host: string) {
  const pattern = websitePattern(host);
  const id = scriptId(host);
  const hosts = await enabledSites();
  await chrome.storage.local.set({ [SITES_KEY]: hosts.filter(value => value !== host) });
  if ((await chrome.scripting.getRegisteredContentScripts({ ids: [id] })).length) {
    await chrome.scripting.unregisterContentScripts({ ids: [id] });
  }
  const tabs = await chrome.tabs.query({ url: [pattern] });
  await Promise.allSettled(tabs.filter(tab => tab.id !== undefined).map(tab =>
    chrome.tabs.sendMessage(tab.id!, { type: 'SITE_REMOVED' })
  ));
  await chrome.permissions.remove({ origins: [pattern] });
}

export async function syncSites() {
  const hosts = await enabledSites();
  if (!hosts.length) return;
  const registered = new Set((await chrome.scripting.getRegisteredContentScripts()).map(script => script.id));
  const missing: chrome.scripting.RegisteredContentScript[] = [];
  for (const host of hosts) {
    if (!await chrome.permissions.contains({ origins: [websitePattern(host)] })) {
      await removeSite(host);
    } else if (!registered.has(scriptId(host))) {
      missing.push(registration(host));
    }
  }
  if (missing.length) await chrome.scripting.registerContentScripts(missing);
}
