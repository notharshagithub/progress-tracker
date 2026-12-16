import { enabledSites, websiteHost, websitePattern } from '../sites/sites';
import { enableSite, removeSite, syncSites } from './site-access';
import { allCheckpoints, changeStatus, importCheckpoints, migrate, saveCheckpoint, updateBadge, updateCheckpoint, removeCheckpoint } from '../storage/store';
import type { Checkpoint, Status } from '../types';

let unfinishedIds: Promise<Set<string>> | undefined;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.checkpoints) unfinishedIds = undefined;
});
function trackedActivities() {
  return unfinishedIds ??= allCheckpoints().then(rows => new Set(rows.filter(row => row.status === 'in-progress').map(row => row.activityId)), error => {
    unfinishedIds = undefined;
    throw error;
  });
}

let writes = Promise.resolve();
function write<T>(action: () => Promise<T>): Promise<T> {
  const result = writes.then(action);
  writes = result.then(() => undefined, () => undefined);
  return result;
}
async function activeTab(windowId?: number, fromDashboard = false) {
  const window = typeof windowId === 'number' && windowId >= 0 ? { windowId } : { lastFocusedWindow: true };
  const [tab] = await chrome.tabs.query({ ...window, active: true });
  if (!fromDashboard && !tab?.url?.startsWith(chrome.runtime.getURL(''))) return tab;
  const tabs = await chrome.tabs.query(window);
  return tabs.filter(candidate => candidate.url?.startsWith('https://') || candidate.url?.startsWith('http://'))
    .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
}
async function sendToPage(tabId: number, type: string) {
  try {
    return await chrome.tabs.sendMessage(tabId, { type });
  } catch {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    return chrome.tabs.sendMessage(tabId, { type });
  }
}

chrome.runtime.onInstalled.addListener(() => { void write(async () => { await migrate(); await syncSites(); }).catch(console.error); });
chrome.runtime.onStartup.addListener(() => { void updateBadge(); void write(syncSites).catch(console.error); });
// Chrome may take focus from the toolbar popup while showing its permission prompt.
chrome.permissions.onAdded.addListener(({ origins }) => {
  for (const origin of origins ?? []) {
    const host = websiteHost(origin.replace(/^\*:/, 'https:'));
    if (!host || host.includes('*')) continue;
    if (websitePattern(host) === origin) void write(() => enableSite(host)).catch(console.error);
  }
});
chrome.permissions.onRemoved.addListener(() => { void write(syncSites).catch(console.error); });
chrome.tabs.onRemoved.addListener(id => { void chrome.storage.session.remove(`resume:${id}`); });
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  void (async () => {
    switch (message.type) {
      case 'ADD_SITE':
        await write(() => enableSite(message.host, message.tabId));
        return { ok: true };
      case 'REMOVE_SITE':
        await write(() => removeSite(sender.tab && sender.url && !sender.url.startsWith(chrome.runtime.getURL(''))
          ? websiteHost(sender.url) ?? '' : message.host));
        return { ok: true };
      case 'SAVE_CURRENT': {
        const dashboard = sender.url === chrome.runtime.getURL('popup.html?dashboard=1');
        const tab = await activeTab(message.windowId, dashboard);
        const host = websiteHost(tab?.url);
        if (tab?.id === undefined || !host) {
          return { ok: false, error: 'Switch to a website tab, then click Save page again.' };
        }
        if (!(await enabledSites()).includes(host)) return { ok: false, error: 'Use Add website to enable saving on this site.' };
        try {
          const result = await sendToPage(tab.id, 'CAPTURE');
          if (!result?.ok) return { ok: false, error: result?.error || 'This page could not be read. Refresh the tab and try again.' };
          const checkpoint = await write(() => saveCheckpoint(result.checkpoint));
          return { ok: true, checkpoint };
        } catch {
          return { ok: false, error: 'Chrome blocked access to this page. On a regular website, check the extension’s site access or refresh the tab.' };
        }
      }
      case 'CAN_AUTO_SAVE':
        return { ok: (await trackedActivities()).has(message.activityId) };
      case 'SAVE':
      case 'AUTO_SAVE': {
        const checkpoint = await write(() => saveCheckpoint(message.checkpoint as Checkpoint, message.type === 'AUTO_SAVE'));
        return message.type === 'AUTO_SAVE' ? { ok: !!checkpoint } : { ok: !!checkpoint, checkpoint };
      }
      case 'COMPLETE_CURRENT':
        return write(async () => {
          const row = (await allCheckpoints()).find(c => c.activityId === message.activityId && c.status === 'in-progress');
          if (!row) return { ok: false };
          await changeStatus(row.id, 'completed');
          return { ok: true };
        });
      case 'STATUS':
        await write(() => changeStatus(message.id, message.status as Status));
        return { ok: true };
      case 'EDIT':
        await write(() => updateCheckpoint(message.id, message.patch));
        return { ok: true };
      case 'DELETE':
        await write(() => removeCheckpoint(message.id));
        return { ok: true };
      case 'IMPORT':
        await write(() => importCheckpoints(message.data));
        return { ok: true };
      case 'RESUME': {
        const row = (await allCheckpoints()).find(c => c.id === message.id);
        if (!row) return { ok: false };
        const url = new URL(row.url);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Unsupported checkpoint URL.');
        const tab = await chrome.tabs.create({ active: true });
        if (tab.id === undefined) throw new Error('Could not create a resume tab.');
        if ((await enabledSites()).includes(url.hostname)) await chrome.storage.session.set({ [`resume:${tab.id}`]: row });
        await chrome.tabs.update(tab.id, { url: url.href });
        return { ok: true };
      }
      case 'CONTENT_READY': {
        if (sender.tab?.id === undefined) return { ok: false };
        const key = `resume:${sender.tab.id}`;
        const checkpoint = (await chrome.storage.session.get(key))[key] as Checkpoint | undefined;
        if (checkpoint && sender.url && new URL(sender.url).origin === new URL(checkpoint.url).origin) {
          return { ok: true, checkpoint };
        }
        return { ok: true };
      }
      case 'RESUME_FINISHED':
        if (sender.tab?.id !== undefined) await chrome.storage.session.remove("resume:" + sender.tab.id);
        return { ok: true };
      case 'OPEN_DASHBOARD':
        await chrome.tabs.create({ url: chrome.runtime.getURL('popup.html?dashboard=1') });
        return { ok: true };
      default:
        return { ok: false };
    }
  })().then(reply, error => reply({ ok: false, error: String(error) }));
  return true;
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'save-progress') return;
  const id = tab?.id ?? (await activeTab())?.id;
  if (id === undefined) return;
  const host = websiteHost((await chrome.tabs.get(id)).url);
  if (host && (await enabledSites()).includes(host)) await sendToPage(id, 'SAVE').catch(() => undefined);
});
