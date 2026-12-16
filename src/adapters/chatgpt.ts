import type { Adapter } from './base';

export const chatgpt: Adapter = {
  site: 'chatgpt',
  identify: url => /(^|\.)chatgpt\.com$/.test(url.hostname) ? url.pathname.match(/\/c\/([^/]+)/)?.[1] : undefined,
  capture(_url, conversationId) {
    return { title: document.title || 'ChatGPT conversation', metadata: { conversationId } };
  }
};
