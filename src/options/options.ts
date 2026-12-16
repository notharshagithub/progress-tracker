import { enabledSites, SITES_KEY } from '../sites/sites';

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const floating = get<HTMLInputElement>('floating');
const autoUpdate = get<HTMLInputElement>('auto-update');
const autoplay = get<HTMLInputElement>('autoplay');
const excluded = get<HTMLTextAreaElement>('excluded');
const save = get<HTMLButtonElement>('save');
const status = get('saved');

interface Settings {
  floating?: boolean;
  autoUpdate?: boolean;
  autoplay?: boolean;
  excluded?: string[];
}

async function loadSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  const prefs = (settings as Settings | undefined) ?? {};
  floating.checked = prefs.floating !== false;
  autoUpdate.checked = !!prefs.autoUpdate;
  autoplay.checked = !!prefs.autoplay;
  excluded.value = (prefs.excluded ?? []).join('\n');
}

let statusTimer = 0;
save.onclick = async () => {
  save.disabled = true;
  clearTimeout(statusTimer);
  try {
    const exclusions = new Set(excluded.value.toLowerCase().split(/[\n,]/).map(value => value.trim()).filter(Boolean));
    await chrome.storage.local.set({ settings: {
      floating: floating.checked,
      autoUpdate: autoUpdate.checked,
      autoplay: autoplay.checked,
      excluded: [...exclusions]
    } });
    status.textContent = 'Settings saved.';
    statusTimer = window.setTimeout(() => { status.textContent = ''; }, 2200);
  } catch {
    status.textContent = 'Couldn’t save settings.';
  } finally {
    save.disabled = false;
  }
};

async function renderSites() {
  const list = get('enabled-sites');
  const sites = await enabledSites();
  if (!sites.length) {
    const empty = document.createElement('li');
    empty.textContent = 'No websites added';
    list.replaceChildren(empty);
    return;
  }
  list.replaceChildren(...sites.map(host => {
    const row = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = host;
    const button = document.createElement('button');
    button.textContent = 'Remove';
    button.type = 'button';
    button.setAttribute('aria-label', `Remove ${host}`);
    button.onclick = async () => {
      button.disabled = true;
      try {
        const result = await chrome.runtime.sendMessage({ type: 'REMOVE_SITE', host });
        get('sites-status').textContent = result?.ok ? `Removed ${host}. Saved checkpoints kept.` : 'Couldn’t remove website.';
      } catch {
        get('sites-status').textContent = 'Couldn’t remove website.';
      } finally {
        button.disabled = false;
      }
    };
    row.append(name, button);
    return row;
  }));
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[SITES_KEY]) void renderSites().catch(() => { get('sites-status').textContent = 'Couldn’t load websites.'; });
});
void renderSites().catch(() => { get('sites-status').textContent = 'Couldn’t load websites.'; });

void loadSettings().catch(() => { status.textContent = 'Couldn’t load settings.'; });
