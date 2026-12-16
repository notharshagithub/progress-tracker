# Progress Tracker

**Resume My Work** is a lightweight Chrome extension that saves your place on a webpage so you can pick up where you left off. Use it for long articles, tutorials, ChatGPT conversations, LeetCode problems, and YouTube videos. Checkpoints stay in your browser profile, and website access is opt-in.

## Download and install

**[Download the ready-to-use Chrome extension](https://raw.githubusercontent.com/notharshagithub/progress-tracker/main/downloads/progress-tracker-1.4.0.zip)**

You need Chrome 116 or later. The ZIP already contains the built extension.

1. Extract the ZIP to a folder you can keep.
2. Open `chrome://extensions` in Chrome and turn on **Developer mode**.
3. Click **Load unpacked**, then select the extracted folder containing `manifest.json`.
4. Open the Extensions toolbar menu and pin **Resume My Work** for quick access.

To update an existing installation, extract the new files into the same extension folder, click **Reload** on its card in `chrome://extensions`, then refresh any open pages.

## Save your first checkpoint

1. Open the website where you want to save your place.
2. Click the extension icon, choose **Add website**, and approve Chrome’s request for that hostname.
3. Scroll to where you want to stop and click **Save page** in the toolbar popup or on the page. You can also press **Alt+Shift+S**.
4. Open the extension and click **Resume** on the saved checkpoint.

The extension tries to return to the saved passage or scroll position. On YouTube, it also tries to restore the playback time. If the page has changed or the site renders content differently, the restored location may be approximate.

Use the dashboard to search checkpoints, edit titles or notes, pin items, or mark work complete. In Settings, you can disable the floating button or enable automatic updates for work you’ve already saved. Remove a website from the popup or **Settings → Added websites**. Your existing checkpoints remain available.

## Privacy and compatibility

Website access is requested for each hostname you add. Checkpoints are stored locally, and the extension uses no account, backend, or analytics. Use **Export** in the dashboard to back up your data before uninstalling. Backups can include URLs, selected text, notes, and code snapshots.

Chrome’s internal pages and the Chrome Web Store restrict extensions from running on the page. ChatGPT, LeetCode, and YouTube layouts can change. LeetCode snapshots may include only the editor lines visible when you saved.

## Build from source

You need Git and Node.js 22.12 or later.

```sh
git clone https://github.com/notharshagithub/progress-tracker.git
cd progress-tracker
npm ci
npm run typecheck
npm test
npm run build
```

Choose **Load unpacked** in `chrome://extensions` and select the resulting `dist` folder.

The service worker in `src/background` coordinates storage, site access, and resume requests. Site-specific capture lives in `src/adapters`, and scroll restoration lives in `src/restoration`. For a browser smoke test, set `CHROME_BIN` to a Chromium or Chrome for Testing executable and run `node scripts/browser-check.mjs`. The script uses a temporary profile and a local fixture.

[Report an issue](https://github.com/notharshagithub/progress-tracker/issues)
