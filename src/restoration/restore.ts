import type { Checkpoint } from '../types';
const norm = (s: string) => s.toLocaleLowerCase().replace(/\s+/g, ' ').trim();
export function matchAnchor(candidates: Array<{ id?: string; text: string }>, anchor: { messageId?: string; exact: string; heading: string }): number {
  if (anchor.messageId) { const i = candidates.findIndex(c => c.id === anchor.messageId); if (i >= 0) return i; }
  if (anchor.exact) { const needle = norm(anchor.exact).slice(0, 100); const i = candidates.findIndex(c => norm(c.text).includes(needle)); if (i >= 0) return i; }
  if (anchor.exact) {
    const words = new Set(norm(anchor.exact).split(' ').filter(w => w.length > 3)); let best = -1, score = 0;
    candidates.forEach((candidate, index) => { const targetWords = new Set(norm(candidate.text).split(' ').filter(w => w.length > 3)); const overlap = [...words].filter(w => targetWords.has(w)).length / Math.max(1, words.size); if (overlap > score) { score = overlap; best = index; } });
    if (score >= .45) return best;
  }
  if (anchor.heading) return candidates.findIndex(c => norm(c.text) === norm(anchor.heading));
  return -1;
}
function waitFor<T>(find: () => T | undefined, timeout: number, media = false): Promise<T | undefined> {
  const immediate = find();
  if (immediate || timeout === 0) return Promise.resolve(immediate);
  return new Promise(resolve => {
    let retry = 0;
    const events = new AbortController();
    const finish = (value?: T) => {
      clearTimeout(deadline);
      clearTimeout(retry);
      observer.disconnect();
      events.abort();
      resolve(value);
    };
    const observer = new MutationObserver(schedule);
    function schedule() {
      if (retry) return;
      retry = window.setTimeout(() => {
        retry = 0;
        const match = find();
        if (match) finish(match);
      }, 250);
    }
    const deadline = window.setTimeout(() => finish(find()), timeout);
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    if (media) document.addEventListener('loadedmetadata', schedule, { capture: true, signal: events.signal });
  });
}
function select(selector: string): HTMLElement | null {
  try { return selector ? document.querySelector<HTMLElement>(selector) : null; } catch { return null; }
}
const messageSelector = '[data-message-author-role]';
const messageId = (el: HTMLElement) => el.getAttribute('data-message-id') || el.id;
function showTarget(target: HTMLElement, approximate: boolean) {
  target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  for (let parent = target.parentElement; parent && parent !== document.scrollingElement; parent = parent.parentElement) {
    if (parent.scrollHeight <= parent.clientHeight || !/auto|scroll/.test(getComputedStyle(parent).overflowY)) continue;
    const targetRect = target.getBoundingClientRect();
    const parentRect = parent.getBoundingClientRect();
    const top = parent.scrollTop + targetRect.top - parentRect.top - (parent.clientHeight - targetRect.height) / 2;
    parent.scrollTo({ top, behavior: 'instant' });
  }
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) target.animate([{ outline: '3px solid #769300', outlineOffset: '4px' }, { outline: '3px solid transparent', outlineOffset: '4px' }], { duration: 2700 });
  indicator(approximate ? 'Closest saved passage restored' : 'You stopped here');
}

const passages = 'p,li,pre,blockquote,h1,h2,h3,h4';
const ignored = 'form,nav,[contenteditable]';

export async function restoreCheckpoint(c: Checkpoint, autoplay = false): Promise<boolean> {
  if (c.site === 'leetcode' && c.notes) indicator('Study note: ' + c.notes, 12000, 66);
  const videoTime = c.metadata.currentTime;
  if (typeof videoTime === 'number' && Number.isFinite(videoTime)) {
    const video = await waitFor(() => {
      const item = document.querySelector('video');
      if (item && !autoplay && c.site === 'youtube' && !item.paused) item.pause();
      return item && item.readyState >= 1 ? item : undefined;
    }, 6500, true);
    if (video) {
      video.currentTime = Number.isFinite(video.duration) ? Math.min(videoTime, video.duration) : videoTime;
      if (autoplay && c.site === 'youtube') void video.play().catch(() => undefined);
      indicator('Saved video position restored');
      return true;
    }
  } else {
    const needle = norm(c.anchor.exact);
    const preferred = select(c.anchor.selector);
    const visible = (el: HTMLElement) => !el.closest(ignored) && el.getClientRects().length > 0;
    const matches = (el: HTMLElement) => norm(el.textContent ?? '').includes(needle) && visible(el);
    const getMessage = () => {
      if (!c.anchor.messageId) return undefined;
      return Array.from(document.querySelectorAll<HTMLElement>(messageSelector)).find(el => messageId(el) === c.anchor.messageId);
    };
    const dynamic = c.site === 'chatgpt' || c.site === 'leetcode';
    const exact = needle ? await waitFor(() => {
      const message = getMessage();
      if (message) {
        for (const item of message.querySelectorAll<HTMLElement>(passages)) if (matches(item)) return item;
      }
      if (preferred?.isConnected && matches(preferred)) return preferred;
      for (const item of document.querySelectorAll<HTMLElement>(passages)) if (matches(item)) return item;
      return undefined;
    }, dynamic ? 5750 : 950) : undefined;
    if (exact) {
      showTarget(exact, false);
      return true;
    }
    // Approximate matching runs at most once, after dynamic content has had time to load.
    const message = getMessage();
    const scope = message ?? document;
    const candidates = Array.from(scope.querySelectorAll<HTMLElement>(passages));
    const words = candidates.map(el => ({ text: (el.textContent ?? '').slice(0, 1400) }));
    const index = matchAnchor(words, { exact: c.anchor.exact, heading: c.anchor.heading });
    const closest = [candidates[index], message, select(c.anchor.selector)].find(el => el && visible(el));
    if (closest) {
      showTarget(closest, true);
      return false;
    }
  }
  const savedContainer = select(c.containerSelector);
  const container = savedContainer ?? document.scrollingElement;
  if (container) {
    const max = Math.max(0, container.scrollHeight - container.clientHeight);
    const relative = (!!c.containerSelector && !savedContainer) || c.scrollY > max;
    container.scrollTo({ top: relative ? max * c.scrollPercent / 100 : c.scrollY, left: c.scrollX, behavior: 'instant' });
  }
  indicator('Closest saved position restored');
  return false;
}

function indicator(text: string, duration = 4200, top = 18) {
  const host = document.createElement('div');
  host.style.cssText = `all:initial;position:fixed;z-index:2147483647;right:18px;top:${top}px;pointer-events:none`;
  const shadow = host.attachShadow({ mode: 'closed' });
  const status = document.createElement('div');
  status.setAttribute('role', 'status');
  status.textContent = text;
  status.style.cssText = 'background:#0c1222;color:#f1f4ff;border:1px solid #35446a;padding:10px 14px;border-radius:12px;font:13px system-ui;max-width:min(420px,75vw);max-height:28vh;overflow:hidden;white-space:pre-wrap;overflow-wrap:anywhere';
  shadow.append(status);
  document.documentElement.append(host);
  setTimeout(() => host.remove(), duration);
}
