import { SITES_KEY } from '../sites/sites';
import { activityId, captureCheckpoint } from '../adapters/base';
import { restoreCheckpoint } from '../restoration/restore';
import { mountControl, type Control } from './control';

interface Settings {
  floating?: boolean;
  excluded?: string[];
  autoplay?: boolean;
  autoUpdate?: boolean;
}
interface Position { left: number; top: number }

const host = location.hostname;
const preferenceKeys = ['settings', SITES_KEY, 'floatingPosition'];
const autoEvents = ['scroll', 'pause', 'input', 'timeupdate'];
const listenerOptions = { capture: true, passive: true } as const;
let prefs: Settings = {};
let position: Position | undefined;
let enabled = false;
let control: Control | undefined;
let autoListening = false;
let restoring = false;
let autoTimer: number | undefined;
let autoBusy = false;
let nextVideoUpdate = 0;
let revision = 0;
let eligibility: { id: string; tracked: boolean } | undefined;

function exclusion() {
  return prefs.excluded?.some(domain => host === domain || host.endsWith('.' + domain));
}
function capture() {
  if (!enabled) return { ok: false, error: 'Add this website to enable saving.' };
  if (exclusion()) return { ok: false, error: 'This site is excluded in Settings.' };
  return { ok: true, checkpoint: captureCheckpoint() };
}
async function save() {
  try {
    const result = capture();
    if (!result.ok) { control?.show(result.error!); return result; }
    const response = await chrome.runtime.sendMessage({ type: 'SAVE', checkpoint: result.checkpoint });
    control?.show(response?.ok ? 'Progress saved.' : 'Couldn’t save this page.');
    return response;
  } catch {
    control?.show('Couldn’t save. Refresh this page and try again.');
    return { ok: false };
  }
}
function mayAutoUpdate() {
  return enabled && prefs.autoUpdate && !exclusion() && !restoring && !document.hidden;
}
async function autoUpdate() {
  autoTimer = undefined;
  if (!mayAutoUpdate() || autoBusy) return;
  autoBusy = true;
  try {
    const id = activityId();
    if (eligibility?.id !== id) {
      const result = await chrome.runtime.sendMessage({ type: 'CAN_AUTO_SAVE', activityId: id });
      eligibility = { id, tracked: !!result?.ok };
    }
    if (!eligibility.tracked || !mayAutoUpdate() || activityId() !== id) return;
    await chrome.runtime.sendMessage({ type: 'AUTO_SAVE', checkpoint: captureCheckpoint() });
  } finally {
    autoBusy = false;
  }
}
function scheduleUpdate(event: Event) {
  if (!mayAutoUpdate() || autoTimer !== undefined) return;
  if (event.type === 'timeupdate') {
    if (performance.now() < nextVideoUpdate) return;
    nextVideoUpdate = performance.now() + 30000;
  }
  autoTimer = window.setTimeout(() => { void autoUpdate().catch(() => undefined); }, 3500);
}
function updateControls() {
  const allowed = enabled && !exclusion();
  if (allowed && prefs.floating !== false && !control) {
    control = mountControl({
      save,
      dashboard: () => chrome.runtime.sendMessage({ type: 'OPEN_DASHBOARD' }),
      complete: () => chrome.runtime.sendMessage({ type: 'COMPLETE_CURRENT', activityId: activityId() }),
      hide: async () => {
        const result = await chrome.runtime.sendMessage({ type: 'REMOVE_SITE', host });
        if (!result?.ok) throw new Error('Could not remove this website.');
      }
    }, position);
  } else if ((!allowed || prefs.floating === false) && control) {
    control.destroy();
    control = undefined;
  }
  const listen = allowed && !!prefs.autoUpdate;
  if (listen === autoListening) return;
  autoListening = listen;
  for (const event of autoEvents) {
    if (listen) window.addEventListener(event, scheduleUpdate, listenerOptions);
    else window.removeEventListener(event, scheduleUpdate, true);
  }
  if (!listen && autoTimer !== undefined) {
    clearTimeout(autoTimer);
    autoTimer = undefined;
  }
}

async function loadPreferences() {
  const atStart = revision;
  const data = await chrome.storage.local.get(preferenceKeys);
  if (atStart !== revision) return loadPreferences();
  prefs = (data.settings as Settings | undefined) ?? {};
  position = data.floatingPosition as Position | undefined;
  enabled = (data[SITES_KEY] as string[] | undefined)?.includes(host) ?? false;
  updateControls();
}
async function restoreIfRequested() {
  if (!enabled || exclusion()) return;
  const result = await chrome.runtime.sendMessage({ type: 'CONTENT_READY' });
  if (!result?.checkpoint || !enabled || exclusion()) return;
  restoring = true;
  try {
    // Normal visits have no timer. Only an actual resume waits for initial scroll settling.
    await new Promise(resolve => setTimeout(resolve, 180));
    if (!enabled || exclusion()) return;
    await restoreCheckpoint(result.checkpoint, prefs.autoplay);
    await chrome.runtime.sendMessage({ type: 'RESUME_FINISHED' });
  } finally {
    restoring = false;
  }
}
function initialize() {
  const ready = loadPreferences();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.checkpoints) eligibility = undefined;
    if (!preferenceKeys.some(key => key in changes)) return;
    revision++;
    if (changes.settings) prefs = (changes.settings.newValue as Settings | undefined) ?? {};
    if (changes[SITES_KEY]) enabled = (changes[SITES_KEY].newValue as string[] | undefined)?.includes(host) ?? false;
    if (changes.floatingPosition) position = changes.floatingPosition.newValue as Position | undefined;
    updateControls();
  });
  chrome.runtime.onMessage.addListener((message, _sender, reply) => {
    if (message.type === 'SITE_REMOVED') {
      revision++;
      enabled = false;
      updateControls();
      reply({ ok: true });
      return;
    }
    if (message.type === 'CAPTURE' || message.type === 'SAVE') {
      void ready.then(() => message.type === 'CAPTURE' ? capture() : save())
        .then(reply, () => reply({ ok: false }));
      return true;
    }
  });
  void ready.then(restoreIfRequested).catch(() => undefined);
}

const instance = globalThis as typeof globalThis & { resumeMyWorkLoaded?: boolean };
if (!instance.resumeMyWorkLoaded) {
  instance.resumeMyWorkLoaded = true;
  initialize();
}
