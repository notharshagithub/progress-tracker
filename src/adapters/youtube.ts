import type { Adapter } from './base';

export const youtube: Adapter = {
  site: 'youtube',
  identify(url) {
    if (url.hostname === 'youtu.be') return url.pathname.split('/')[1] || undefined;
    if (!/(^|\.)youtube\.com$/.test(url.hostname)) return;
    return url.searchParams.get('v') || url.pathname.match(/^\/(shorts|live|embed)\/([^/]+)/)?.[2];
  },
  capture(url, videoId) {
    const video = document.querySelector('video');
    return {
      title: `YouTube — ${document.querySelector('h1 yt-formatted-string')?.textContent?.trim() || document.title}`,
      metadata: {
        videoId,
        currentTime: video?.currentTime ?? (parseFloat(url.searchParams.get('t') ?? '') || 0),
        duration: Number.isFinite(video?.duration) ? video?.duration : 0
      }
    };
  }
};
