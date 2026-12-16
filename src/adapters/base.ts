import { chatgpt } from './chatgpt';
import { leetcode } from './leetcode';
import { youtube } from './youtube';
import type { Checkpoint, SiteType, TextAnchor } from '../types';
import { CURRENT_SCHEMA } from '../types';

export interface CaptureContext { metadata: Record<string, unknown>; title?: string; }
export interface Adapter {
  site: SiteType;
  identify(url: URL): string | undefined;
  capture(url: URL, id: string): CaptureContext;
}
const adapters = [chatgpt, leetcode, youtube];
const clean = (text: string, max = 500) => text.slice(0, max * 3).replace(/\s+/g, ' ').trim().slice(0, max);

function identify(url: URL) {
  for (const adapter of adapters) {
    const id = adapter.identify(url);
    if (id) return { adapter, id, key: adapter.site + ':' + id };
  }
  return { adapter: undefined, id: '', key: genericActivity(url) };
}

export function activityId() { return identify(cleanPageUrl()).key; }
function genericActivity(url: URL) {
  const route = /^#(?:!|\/)/.test(url.hash) ? url.hash : '';
  return `other:${url.origin}${url.pathname}${url.search}${route}`;
}
function selectorFor(element: Element): string {
  if (element.id) return '#' + CSS.escape(element.id);
  const parts: string[] = [];
  let current: Element | null = element;
  while (current && current !== document.body && parts.length < 5) {
    const parent: Element | null = current.parentElement;
    let part = current.tagName.toLowerCase();
    for (const name of Array.from(current.classList).slice(0, 2)) part += '.' + CSS.escape(name);
    if (parent) {
      const tag = current.tagName;
      const siblings = Array.from(parent.children).filter(child => child.tagName === tag);
      if (siblings.length > 1) part += `:nth-of-type(${siblings.indexOf(current) + 1})`;
    }
    parts.unshift(part);
    current = parent;
  }
  return parts.join(' > ');
}

function closestScroller(element: Element): HTMLElement {
  const root = (document.scrollingElement ?? document.documentElement) as HTMLElement;
  for (let node = element.parentElement; node && node !== root; node = node.parentElement) {
    if (node.scrollHeight <= node.clientHeight + 10) continue;
    if (/auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
  }
  return root;
}

const passage = 'p,li,pre,blockquote,h1,h2,h3,h4';
const ignored = 'nav,aside,header,footer,form,input,textarea,select,[contenteditable]';

function visiblePassage(): HTMLElement | null {
  const line = innerHeight * .43;
  const usable = (el: HTMLElement) => !el.closest(ignored) && clean(el.textContent ?? '', 120).length > 20;
  for (const x of [.5, .35, .65]) {
    const nearby = document.elementFromPoint(innerWidth * x, line)?.closest<HTMLElement>(passage);
    if (nearby && usable(nearby)) return nearby;
  }
  let best: HTMLElement | null = null;
  let distance = Infinity;
  for (const element of document.querySelectorAll<HTMLElement>(passage)) {
    const rect = element.getBoundingClientRect();
    if (rect.top >= innerHeight * .67 || rect.bottom <= innerHeight * .2 || !rect.width || !rect.height) continue;
    const next = Math.max(rect.top - line, line - rect.bottom, 0);
    if (next >= distance || !usable(element)) continue;
    best = element;
    distance = next;
    if (!distance) break;
  }
  return best;
}

export function captureCheckpoint(): Checkpoint {
  const page = cleanPageUrl();
  const { adapter, id: adapterId, key } = identify(page);
  const context = adapter?.capture(page, adapterId);
  const selection = window.getSelection();
  const selectedText = selection?.anchorNode?.parentElement?.closest(ignored) ? '' : clean(selection?.toString() ?? '', 800);
  const anchorEl = visiblePassage();
  const message = anchorEl?.closest<HTMLElement>('[data-message-author-role]');
  const text = clean(anchorEl?.innerText ?? '', 800);
  const neighboringText = (element?: Element | null) =>
    element?.matches(passage) && !element.querySelector(ignored) ? clean(element.textContent ?? '', 120) : '';
  const before = neighboringText(anchorEl?.previousElementSibling);
  const after = neighboringText(anchorEl?.nextElementSibling);
  let heading = '';
  if (anchorEl) {
    const headings = document.querySelectorAll<HTMLElement>('h1,h2,h3,h4');
    for (let i = headings.length - 1; i >= 0; i--) {
      const node = headings[i];
      if (!node.closest(ignored) && (node === anchorEl || (node.compareDocumentPosition(anchorEl) & Node.DOCUMENT_POSITION_FOLLOWING))) {
        heading = clean(node.textContent ?? '', 300);
        break;
      }
    }
  }
  const scroller = anchorEl ? closestScroller(anchorEl) : (document.scrollingElement ?? document.documentElement) as HTMLElement;
  const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight), isDoc = scroller === document.scrollingElement;
  const anchor: TextAnchor = {
    exact: text, before, after, heading,
    selector: anchorEl ? selectorFor(anchorEl) : '',
    messageId: message?.getAttribute('data-message-id') || message?.id || undefined,
    role: message?.getAttribute('data-message-author-role') || undefined
  };
  const now = Date.now();
  const scrollTop = isDoc ? scrollY : scroller.scrollTop;
  return {
    id: crypto.randomUUID?.() ?? `${now}-${Math.random().toString(36).slice(2)}`,
    activityId: key, url: page.href, domain: page.hostname, title: context?.title || document.title || page.hostname,
    site: adapter?.site ?? 'other', favicon: '', createdAt: now, updatedAt: now, status: 'in-progress', notes: '',
    scrollX: isDoc ? scrollX : scroller.scrollLeft, scrollY: scrollTop,
    scrollPercent: Math.max(0, Math.min(100, Math.round(scrollTop / maxScroll * 100))),
    containerSelector: isDoc ? '' : selectorFor(scroller), anchor, selectedText,
    metadata: context?.metadata ?? {}, schemaVersion: CURRENT_SCHEMA
  };
}

function cleanPageUrl(): URL {
  const pageUrl = new URL(location.href);
  pageUrl.username = ''; pageUrl.password = '';
  for (const key of [...pageUrl.searchParams.keys()]) if (/token|password|secret|auth|credential|signature|api.?key/i.test(key)) pageUrl.searchParams.delete(key);
  if (/token|password|secret|auth|credential/i.test(pageUrl.hash)) pageUrl.hash = '';
  return pageUrl;
}
