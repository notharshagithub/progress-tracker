import { enabledSites, SITES_KEY, websiteHost, websitePattern } from '../sites/sites';
import { allCheckpoints } from '../storage/store';
import type { Checkpoint, Status } from '../types';

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const cards = get('cards');
const search = get<HTMLInputElement>('search');
const site = get<HTMLSelectElement>('site');
const sort = get<HTMLSelectElement>('sort');
const save = get<HTMLButtonElement>('save-current');
const feedback = get('feedback');
const feedbackAction = get<HTMLButtonElement>('feedback-action');
const filters = [...document.querySelectorAll<HTMLButtonElement>('[data-filter]')];
let status: Status = 'in-progress';
let rows: Checkpoint[] = [];
let windowId: number | undefined;
let feedbackTimer = 0;

function dismiss() {
  clearTimeout(feedbackTimer);
  feedback.hidden = true;
  feedbackAction.onclick = null;
}

function notify(message: string, kind = 'success', undo?: () => Promise<void>) {
  dismiss();
  get('feedback-text').textContent = message;
  feedback.dataset.kind = kind;
  feedbackAction.hidden = !undo;
  if (undo) feedbackAction.onclick = () => { dismiss(); void undo(); };
  feedback.hidden = false;
  if (kind !== 'error') feedbackTimer = window.setTimeout(dismiss, undo ? 8000 : 4200);
}

async function request(type: string, data: object, failure: string) {
  try {
    const result = await chrome.runtime.sendMessage({ type, ...data });
    if (result?.ok) return result;
    notify(result?.error ?? failure, 'error');
  } catch {
    notify(failure, 'error');
  }
  return null;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function action(label: string, handler: () => unknown, style = '') {
  const button = element('button', style, label);
  button.type = 'button';
  button.onclick = async () => {
    button.disabled = true;
    try { await handler(); }
    catch { notify('The action couldn’t finish. Try again.', 'error'); }
    finally { button.disabled = false; }
  };
  return button;
}

const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const initials = { chatgpt: 'AI', leetcode: 'LC', youtube: 'YT', other: '' };

function makeCard(row: Checkpoint) {
  const article = element('article', 'card');
  article.dataset.site = row.site;
  const header = element('div', 'card-head');
  const identity = element('div', 'card-identity');
  const updated = formatter.format(-Math.floor(Math.max(0, Date.now() - row.updatedAt) / 86400000), 'day');
  const title = element('h3', '', row.title);
  identity.append(title, element('p', 'card-meta', [row.domain, updated, row.pinned ? 'Pinned' : ''].filter(Boolean).join(' · ')));
  const icon = element('span', 'site-icon', initials[row.site] || row.domain.slice(0, 2).toUpperCase());
  icon.setAttribute('aria-hidden', 'true');
  header.append(icon, identity);
  article.append(header);
  const seconds = Number(row.metadata.currentTime) || 0;
  const duration = Number(row.metadata.duration);
  const position = row.site === 'youtube'
    ? `Stopped at ${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
    : row.anchor.heading || row.anchor.exact;
  if (position) article.append(element('p', 'excerpt', position.slice(0, 145)));
  if (row.notes) {
    const note = element('p', 'card-note', row.notes);
    if (row.notes.length > 180 || row.notes.split('\n').length > 3) {
      const disclosure = element('details', 'note-disclosure');
      disclosure.append(element('summary', '', 'Read note'), note);
      article.append(disclosure);
    } else {
      article.append(note);
    }
  }
  const percent = Math.max(0, Math.min(100, Math.round(duration > 0 ? 100 * seconds / duration : row.scrollPercent)));
  const meter = element('progress');
  meter.max = 100;
  meter.value = Number.isFinite(percent) ? percent : 0;
  meter.setAttribute('aria-label', 'Estimated progress');
  const progress = element('div', 'card-progress');
  progress.append(meter, element('span', '', `${meter.value}%`));
  article.append(progress);

  const actions = element('div', 'card-actions');
  const resume = action('Resume', () => request('RESUME', { id: row.id }, 'Couldn’t open the saved page.'), 'primary');
  const nextState = row.status === 'in-progress' ? 'completed' : 'in-progress';
  actions.append(resume, action(nextState === 'completed' ? 'Complete' : 'Reopen', async () => {
    if (!await changeStatus(row.id, nextState)) return;
    if (nextState === 'completed') notify('Marked complete.', 'success', async () => {
      if (await changeStatus(row.id, 'in-progress')) notify('Checkpoint reopened.');
    });
    else notify('Checkpoint reopened.');
  }));
  const menu = element('details', 'card-menu');
  const summary = element('summary', '', 'More ▾');
  summary.setAttribute('aria-label', 'More checkpoint actions');
  menu.append(summary);
  actions.append(menu);
  const more = element('div', 'menu-actions');
  menu.addEventListener('toggle', () => { more.hidden = !menu.open; });
  more.hidden = true;
  more.append(
    action('Edit', () => openEdit(row)),
    action(row.pinned ? 'Unpin' : 'Pin', () => request('EDIT', { id: row.id, patch: { pinned: !row.pinned } }, 'Couldn’t update pin.')),
    action('Delete', () => openDelete(row), 'danger')
  );
  if (row.status !== 'archived') more.prepend(action('Archive', async () => {
    if (await changeStatus(row.id, 'archived')) notify('Checkpoint archived.');
  }));
  if (row.site === 'leetcode' && typeof row.metadata.codeSnapshot === 'string' && row.metadata.codeSnapshot) {
    const code = row.metadata.codeSnapshot;
    more.prepend(action('Copy snapshot', async () => {
      try { await navigator.clipboard.writeText(code); notify('Snapshot copied.'); }
      catch { notify('Clipboard access was blocked.', 'error'); }
    }));
  }
  article.append(actions, more);
  return article;
}

function draw() {
  const query = search.value.trim().toLowerCase();
  const visible = rows.filter(row =>
    row.status === status && (site.value === 'all' || row.site === site.value) &&
    (!query || [row.title, row.domain, row.url, row.notes].some(value => value.toLowerCase().includes(query)))
  );
  visible.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || (
    sort.value === 'oldest' ? a.createdAt - b.createdAt :
    sort.value === 'website' ? a.domain.localeCompare(b.domain) : b.updatedAt - a.updatedAt
  ));
  cards.replaceChildren(...visible.map(makeCard));
  const unfinished = rows.filter(row => row.status === 'in-progress').length;
  get('count').textContent = `${unfinished} unfinished`;
  get('empty').hidden = visible.length > 0;
  const filtered = query || site.value !== 'all';
  get('empty-title').textContent = filtered ? 'No matching checkpoints' :
    status === 'completed' ? 'No completed checkpoints' : status === 'archived' ? 'No archived checkpoints' : 'Nothing saved yet';
  get('empty-description').textContent = filtered ? 'Try a different search or website.' :
    status === 'in-progress' ? 'Add a website, then save your place from the toolbar or the page.' : '';
}

async function refresh() {
  try { rows = await allCheckpoints(); draw(); }
  catch { notify('Couldn’t load saved checkpoints.', 'error'); }
}

function chooseStatus(next: Status) {
  status = next;
  for (const filter of filters) filter.setAttribute('aria-pressed', String((filter.dataset.filter === 'all' ? 'in-progress' : filter.dataset.filter) === status));
  draw();
}

const changeStatus = (id: string, next: Status) => request('STATUS', { id, status: next }, 'Couldn’t update checkpoint.');

const edit = get<HTMLDialogElement>('edit-dialog');
const remove = get<HTMLDialogElement>('delete-dialog');
const editTitle = get<HTMLInputElement>('edit-title');
const editNotes = get<HTMLTextAreaElement>('edit-notes');
let editing: Checkpoint | undefined;
let deleting: Checkpoint | undefined;

function openEdit(row: Checkpoint) {
  editing = row;
  editTitle.value = row.title;
  editNotes.value = row.notes;
  edit.showModal();
}
function openDelete(row: Checkpoint) {
  deleting = row;
  get('delete-title').textContent = row.title;
  remove.showModal();
}
async function submit(form: HTMLFormElement, handler: () => Promise<void>) {
  const button = form.querySelector<HTMLButtonElement>('[type=submit]')!;
  if (button.disabled) return;
  button.disabled = true;
  try { await handler(); }
  finally { button.disabled = false; }
}
get<HTMLFormElement>('edit-form').onsubmit = event => {
  event.preventDefault();
  if (!editing) return;
  const title = editTitle.value.trim();
  if (!title) { editTitle.focus(); return; }
  const id = editing.id;
  void submit(event.currentTarget as HTMLFormElement, async () => {
    const result = await request('EDIT', { id, patch: { title, customTitle: title !== editing?.title || editing?.customTitle, notes: editNotes.value } }, 'Couldn’t save changes.');
    if (edit.open) edit.close();
    if (result) notify('Changes saved.');
  });
};
get<HTMLFormElement>('delete-form').onsubmit = event => {
  event.preventDefault();
  if (!deleting) return;
  const id = deleting.id;
  void submit(event.currentTarget as HTMLFormElement, async () => {
    const result = await request('DELETE', { id }, 'Couldn’t delete checkpoint.');
    if (remove.open) remove.close();
    if (result) notify('Checkpoint deleted.');
  });
};
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-close]')) {
  button.onclick = () => get<HTMLDialogElement>(button.dataset.close!).close();
}

save.onclick = async () => {
  save.disabled = true;
  save.textContent = 'Saving…';
  dismiss();
  try {
    const result = await request('SAVE_CURRENT', { windowId }, 'Couldn’t save this page. Refresh it and try again.');
    if (!result) return;
    search.value = '';
    site.value = 'all';
    chooseStatus('in-progress');
    await refresh();
    const title = String(result.checkpoint?.title || 'Page');
    notify(`Saved · ${title.length > 60 ? title.slice(0, 59) + '…' : title}`);
  } finally {
    save.disabled = false;
    save.textContent = '＋ Save page';
  }
};

get('feedback-close').onclick = dismiss;
for (const button of filters) button.onclick = () => chooseStatus(button.dataset.filter === 'all' ? 'in-progress' : button.dataset.filter as Status);
search.oninput = sort.onchange = site.onchange = draw;
if (location.search) document.body.classList.add('wide');
const sidePanel = get<HTMLButtonElement>('side-panel');
sidePanel.hidden = new URLSearchParams(location.search).has('panel');
const siteAccess = get('site-access');
const siteToggle = get<HTMLButtonElement>('site-access-toggle');
let currentSite: { host: string; tabId: number; enabled: boolean } | undefined;

async function refreshSite() {
  const window = await chrome.windows.getCurrent();
  windowId = window.id;
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  const host = websiteHost(tab?.url);
  currentSite = undefined;
  siteAccess.hidden = !host || tab?.id === undefined;
  if (!host || tab?.id === undefined) return;
  const enabled = (await enabledSites()).includes(host);
  currentSite = { host, enabled, tabId: tab.id };
  get('site-access-label').textContent = host;
  get('site-access-state').textContent = enabled ? 'Saving enabled' : 'Enable saving for this site';
  siteAccess.dataset.enabled = String(enabled);
  siteToggle.textContent = enabled ? 'Remove website' : 'Add website';
}

siteToggle.onclick = async () => {
  const target = currentSite;
  if (!target) return;
  siteToggle.disabled = true;
  try {
    if (!target.enabled) {
      const granted = await chrome.permissions.request({ origins: [websitePattern(target.host)] });
      if (!granted) { notify('Website access wasn’t granted.', 'error'); return; }
    }
    const type = target.enabled ? 'REMOVE_SITE' : 'ADD_SITE';
    const result = await request(type, target, 'Couldn’t update website access.');
    if (result) notify(target.enabled ? 'Website removed. Checkpoints kept.' : 'Website added.');
  } catch {
    notify('Couldn’t update website access.', 'error');
  } finally {
    siteToggle.disabled = false;
    void refreshSite().catch(() => undefined);
  }
};
void refreshSite().catch(() => undefined);
chrome.tabs.onActivated.addListener(() => { void refreshSite().catch(() => undefined); });
sidePanel.onclick = () => {
  if (windowId !== undefined) void chrome.sidePanel.open({ windowId }).catch(() => notify('Couldn’t open the side panel.', 'error'));
};
get('settings').onclick = () => { void chrome.runtime.openOptionsPage().catch(() => notify('Couldn’t open settings.', 'error')); };

get('export').onclick = async () => {
  try {
    const checkpoints = await allCheckpoints();
    const blob = new Blob([JSON.stringify({ version: 1, exportedAt: Date.now(), checkpoints }, null, 2)], { type: 'application/json' });
    const link = element('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'resume-my-work-backup.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  } catch { notify('Couldn’t export the backup.', 'error'); }
};
const importFile = get<HTMLInputElement>('import-file');
get('import').onclick = () => importFile.click();
importFile.onchange = async () => {
  const file = importFile.files?.[0];
  importFile.value = '';
  if (!file) return;
  if (file.size > 10_000_000) { notify('Backup file is too large.', 'error'); return; }
  try {
    const data: unknown = JSON.parse(await file.text());
    if (await request('IMPORT', { data }, 'Couldn’t import the backup.')) notify('Backup imported.');
  } catch { notify('Choose a valid JSON backup.', 'error'); }
};

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.checkpoints) void refresh();
  if (area === 'local' && changes[SITES_KEY]) void refreshSite().catch(() => undefined);
});
void refresh();
