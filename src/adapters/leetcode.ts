import type { Adapter } from './base';

export const leetcode: Adapter = {
  site: 'leetcode',
  identify: url => /(^|\.)leetcode\.com$/.test(url.hostname) ? url.pathname.match(/^\/problems\/([^/]+)/)?.[1] : undefined,
  capture(url, slug) {
    const tab = url.pathname.split('/')[3];
    const name = document.querySelector('[data-cy="question-title"], .text-title-large, h1')?.textContent?.trim()
      || slug?.replaceAll('-', ' ') || document.title;
    const editor = document.querySelector<HTMLTextAreaElement>('.monaco-editor textarea, .CodeMirror textarea');
    const rendered = document.querySelector<HTMLElement>('.monaco-editor .view-lines, .cm-editor .cm-content');
    // Monaco can virtualize lines. A DOM snapshot may cover only the visible portion.
    const code = rendered?.innerText.replaceAll('\u00a0', ' ') || editor?.value || '';
    const language = document.querySelector('[data-cy="lang-select"], button[aria-label*="anguage"]')?.textContent?.trim() ?? '';
    return {
      title: `LeetCode — ${name}`,
      metadata: { problemSlug: slug, problemNumber: name.match(/^\d+/)?.[0], tab, codeSnapshot: code.slice(0, 50000), language }
    };
  }
};
