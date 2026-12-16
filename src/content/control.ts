interface ControlActions {
  save(): Promise<{ ok?: boolean } | undefined>;
  dashboard(): Promise<unknown>;
  complete(): Promise<{ ok?: boolean }>;
  hide(): Promise<void>;
}

export interface Control {
  destroy(): void;
  show(message: string): void;
}

const css = `
:host { all: initial; position: fixed; right: 18px; bottom: 18px; z-index: 2147483646; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
button { border: 0; cursor: pointer; font: 650 12px/1.25 system-ui, sans-serif; }
button:disabled { opacity: .65; cursor: wait; }
button:focus-visible { outline: 2px solid #d9ff60; outline-offset: 3px; }
.bar { display: flex; align-items: stretch; background: #0c1222; color: white; border: 1px solid #35446a; border-radius: 11px; box-shadow: 0 6px 22px #0c12223d; }
.bar button { color: inherit; background: transparent; padding: 9px 11px; }
.bar button:hover { background: #18233c; }
.bar .save { border-radius: 10px 0 0 10px; color: #0c1400; background: #d9ff60; font-weight: 760; }
.bar .save:hover { background: #b6e62a; }
.bar .menu-toggle { border-left: 1px solid #35446a; border-radius: 0 10px 10px 0; touch-action: none; }
.menu,.message { position: absolute; right: 0; bottom: calc(100% + 7px); color: #f1f4ff; background: #0c1222; border: 1px solid #35446a; box-shadow: 0 6px 22px #0c12223d; border-radius: 10px; }
:host(.opens-down) .menu, :host(.opens-down) .message { top: calc(100% + 7px); bottom: auto; }
:host(.opens-right) .menu, :host(.opens-right) .message { left: 0; right: auto; }
.menu { width: 172px; padding: 4px; display: grid; }
.menu button { color: inherit; background: transparent; border-radius: 7px; text-align: left; padding: 8px; }
.menu button:hover { background: #18233c; }
.message { display: flex; align-items: center; padding: 6px 6px 6px 9px; width: max-content; max-width: min(224px, 85vw); font: 12px/1.35 system-ui, sans-serif; gap: 5px; }
.message button { background: transparent; color: inherit; padding: 4px; font-size: 16px; }
`;

export function mountControl(actions: ControlActions, position?: { left: number; top: number }): Control {
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'closed' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  root.adoptedStyleSheets = [sheet];

  function button(label: string, className = '') {
    const node = document.createElement('button');
    node.type = 'button';
    node.textContent = label;
    if (className) node.className = className;
    return node;
  }
  const bar = document.createElement('div');
  bar.className = 'bar';
  const save = button('Save page', 'save');
  const toggle = button('⋯', 'menu-toggle');
  toggle.title = 'Checkpoint options. Drag to move.';
  toggle.setAttribute('aria-label', 'Checkpoint options');
  toggle.setAttribute('aria-expanded', 'false');
  bar.append(save, toggle);
  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.hidden = true;
  const message = document.createElement('div');
  message.className = 'message';
  message.hidden = true;
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  const close = button('×');
  close.setAttribute('aria-label', 'Dismiss message');
  message.append(status, close);
  root.append(bar, menu, message);

  const events = new AbortController();
  const eventOptions = { signal: events.signal };
  let timer = 0;
  function setOpen(open: boolean) {
    menu.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) dismiss();
  }
  function dismiss() {
    clearTimeout(timer);
    message.hidden = true;
  }
  function show(text: string) {
    dismiss();
    setOpen(false);
    status.textContent = text;
    message.hidden = false;
    timer = window.setTimeout(dismiss, 3400);
  }

  async function savePage() {
    if (save.disabled) return;
    save.disabled = true;
    save.textContent = 'Saving…';
    try { await actions.save(); }
    catch { show('Refresh this page and try again.'); }
    finally { save.textContent = 'Save page'; save.disabled = false; }
  }
  // Preserve a text selection when clicking the floating save control.
  save.addEventListener('mousedown', event => event.preventDefault());
  save.onclick = () => { void savePage(); };
  close.onclick = dismiss;
  const menuItem = (label: string, run: () => Promise<unknown>) => {
    const item = button(label);
    item.onclick = () => {
      setOpen(false);
      void run().catch(() => show('Couldn’t finish. Refresh the page and try again.'));
    };
    menu.append(item);
  };
  menuItem('Open dashboard', actions.dashboard);
  menuItem('Mark complete', async () => show((await actions.complete())?.ok ? 'Marked complete.' : 'No unfinished checkpoint on this page.'));
  menuItem('Remove this website', actions.hide);
  window.addEventListener('pointerdown', event => {
    if (!event.composedPath().includes(host)) { setOpen(false); dismiss(); }
  }, { capture: true, ...eventOptions });
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || (menu.hidden && message.hidden)) return;
    const wasOpen = !menu.hidden;
    setOpen(false);
    dismiss();
    if (wasOpen) toggle.focus();
  }, eventOptions);

  function move(left: number, top: number) {
    left = Math.max(6, Math.min(window.innerWidth - host.offsetWidth - 6, left));
    top = Math.max(6, Math.min(window.innerHeight - host.offsetHeight - 6, top));
    host.style.inset = `${top}px auto auto ${left}px`;
    host.classList.toggle('opens-down', top < 130);
    host.classList.toggle('opens-right', left < 180);
  }
  let drag: { x: number; y: number; left: number; top: number; moved: boolean } | undefined;
  let dragged = false;
  toggle.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    const rect = host.getBoundingClientRect();
    drag = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false };
    dragged = false;
    toggle.setPointerCapture(event.pointerId);
  });
  toggle.addEventListener('pointermove', event => {
    if (!drag) return;
    const x = event.clientX - drag.x;
    const y = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(x, y) < 6) return;
    drag.moved = true;
    setOpen(false);
    dismiss();
    move(drag.left + x, drag.top + y);
  });
  toggle.addEventListener('pointerup', () => {
    dragged = !!drag?.moved;
    drag = undefined;
    if (dragged) {
      const { left, top } = host.getBoundingClientRect();
      void chrome.storage.local.set({ floatingPosition: { left, top } }).catch(() => undefined);
    }
  });
  toggle.addEventListener('pointercancel', () => { drag = undefined; dragged = false; });
  toggle.onclick = () => {
    if (!dragged) setOpen(menu.hidden);
    dragged = false;
    if (!menu.hidden) menu.querySelector('button')?.focus();
  };
  window.addEventListener('resize', () => {
    if (!host.style.top) return;
    const { left, top } = host.getBoundingClientRect();
    move(left, top);
  }, eventOptions);
  document.documentElement.append(host);
  if (position && Number.isFinite(position.left) && Number.isFinite(position.top)) move(position.left, position.top);
  return { show, destroy: () => { dismiss(); events.abort(); host.remove(); } };
}
