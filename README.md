# Progress Tracker

**Resume My Work** is a lightweight Chrome extension that saves where you stopped on a webpage. Save a checkpoint before closing a tutorial, pausing a video, or switching away from a coding problem. Later, open the dashboard and choose **Resume** to return to the page and its saved position.

Checkpoints live in your Chrome profile. The extension starts with an empty list of enabled websites and asks for access to each hostname you add.

[Download](#download-and-install) · [Save your first checkpoint](#save-your-first-checkpoint) · [Settings](#website-access-and-settings) · [Troubleshooting](#troubleshooting) · [Build from source](#build-from-source)

## Download and install

**[Download the ready-to-use extension (v1.4.0 ZIP)](https://raw.githubusercontent.com/notharshagithub/progress-tracker/main/downloads/progress-tracker-1.4.0.zip)**

You need **Chrome 116 or later**. This ZIP contains the built extension, so you can install it without Git or Node.js.

1. Extract the ZIP to a folder you plan to keep. Open the extracted `progress-tracker` folder and check that it contains `manifest.json`.
2. In Chrome, open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted `progress-tracker` folder.
4. Open Chrome’s **Extensions** toolbar menu and pin **Resume My Work**.

### Update an existing installation

Export a backup from the dashboard first. Extract the new download and copy its contents into the same folder Chrome currently uses for the extension. Click **Reload** on the **Resume My Work** card in `chrome://extensions`, then refresh the websites you already had open. Keeping the same extension folder and Chrome profile lets you continue using the existing checkpoint storage.

## Save your first checkpoint

1. Open an article or tutorial and click **Resume My Work** in the toolbar.
2. Click **Add website** and approve Chrome’s request for that hostname.
3. Scroll partway down the page and click **Save page** on the floating control or in the toolbar popup. The default shortcut is **Alt+Shift+S**.
4. Close the tab if you like. Open the extension dashboard and click **Resume** on the saved checkpoint. It opens the page in a new tab and tries to restore the saved passage or position.

Save again after making more progress to update the existing unfinished checkpoint for that activity. Use **More → Edit** on a checkpoint to give it a clear title or add a note about where to continue.

## What can be saved?

| Page | What Resume tries to restore |
| --- | --- |
| Articles, tutorials, and other enabled webpages | A saved passage or heading, with a scroll position as a fallback. This includes pages that scroll inside a separate panel. |
| ChatGPT | The position in a saved conversation, using the saved message or passage when it’s available. |
| LeetCode | The problem page and reading position. If code was captured, use **Copy snapshot** in the checkpoint menu to retrieve it. The editor contents and cursor are left to you. |
| YouTube | The saved playback time. **Autoplay resumed videos** in Settings controls whether the extension tries to start playback. |

Restore results depend on the site’s layout and what has loaded. If text moved or disappeared, Resume may land near the saved position. LeetCode snapshots can be partial when the editor renders only visible lines.

## Manage your checkpoints

- **Find work.** Search by title, website, URL, or note. Filter by website and switch between **Unfinished**, **Completed**, and **Archived**.
- **Keep work easy to find.** Open **More → Pin** to keep important checkpoints at the top. Use **More → Edit** to change a title or note.
- **Finish or set aside work.** Click **Complete** when you’re done. A short **Undo** option appears after completion. Use **More → Archive** to set work aside, or **Reopen** to return completed or archived work to **Unfinished**.
- **Keep the dashboard open.** Use **Open side panel** in the popup header to view checkpoints alongside the current page.

## Website access and settings

| Setting or action | What it does |
| --- | --- |
| **Add website** | Enables capture and restoration for the current hostname. Add a subdomain separately if you need it. |
| **Remove website** | Removes the floating control and stops capture on that hostname. Saved checkpoints stay in the dashboard. **Resume** can still open their URLs. |
| **Floating save button** | Shows or hides the on-page control. You can save from the toolbar popup on an enabled site. Drag the floating control’s menu button to move it. |
| **Update saved progress automatically** | Updates checkpoints for unfinished work you’ve already saved. Manual saving is the default. |
| **Excluded websites** | Blocks capture on the listed hostnames and their subdomains. Enter one hostname per line. |
| **Keyboard shortcut** | Change **Alt+Shift+S** in `chrome://extensions/shortcuts` if it conflicts with another shortcut. |

Remove a site from the popup, the floating control’s menu, or **Settings → Added websites**. Click **Save settings** after changing preferences.

## Back up or move checkpoints

1. Click **Export** in the dashboard to download a JSON backup.
2. In the destination Chrome profile, install the extension and click **Import** in its dashboard.
3. Select the JSON backup and add the websites where you want to use capture and restoration.

Imports merge checkpoints by ID and keep the newer version when both copies have the same ID. The backup contains checkpoint data, which can include URLs, text excerpts, notes, and code snapshots. Store the file somewhere private.

## Troubleshooting

| If you see this | Try this |
| --- | --- |
| Chrome says the manifest is missing. | Extract the ZIP first and select the inner folder that directly contains `manifest.json`. When building from source, select `dist`. |
| The floating button is missing. | Open the toolbar popup and check that you added the current hostname. Confirm **Floating save button** is enabled and check **Excluded websites**. Refresh the tab if you just installed or updated the extension. |
| You can’t add or save an internal page. | Open a regular HTTP or HTTPS webpage. Chrome restricts extension access on `chrome://` pages and sites such as the Chrome Web Store. |
| Resume opens the page without scrolling. | Check whether the hostname is still enabled. Sign in if the original content requires it. If the content moved or was replaced, save a new checkpoint once you find it. |
| Automatic updates are missing. | Enable **Update saved progress automatically**, click **Save settings**, and save that activity once by hand. Auto-update applies to existing unfinished checkpoints. |
| Your checkpoints are missing after switching profiles. | Open the previous Chrome profile, or import a backup from it. Checkpoints are local to the extension in that profile. |

## Privacy

The extension uses local Chrome storage for checkpoints and preferences. It has no backend, analytics, or account. Website access lets the extension show the floating button, read the passage or video position you’re saving, and restore it when you resume.

## Build from source

You need Git and **Node.js 22.12 or later**.

```sh
git clone https://github.com/notharshagithub/progress-tracker.git
cd progress-tracker
npm ci
npm run typecheck
npm test
npm run build
```

The build writes the unpacked extension to `dist/`. In `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select that folder. After rebuilding, reload the extension and refresh the test page.

| Path | Responsibility |
| --- | --- |
| `src/background/` | Service worker, site permissions, and resume handoff |
| `src/content/` | Floating controls and capture on enabled tabs |
| `src/adapters/` | Page context and site-specific capture |
| `src/restoration/` | Passage, scroll, and video restoration |
| `src/storage/` | Checkpoints, deduplication, and backup imports |
| `src/popup/`, `src/options/` | Dashboard and preferences |
| `scripts/` | Build, unit tests, and browser smoke test |

For the browser smoke test, build first, set `CHROME_BIN` to the path to a Chromium or Chrome for Testing executable, and run `node scripts/browser-check.mjs`. It uses a disposable profile and a local webpage to check saving, restoring, site access, and persistence. Site-specific behavior can also be checked manually on the relevant website.

## Report a problem

[Open a GitHub issue](https://github.com/notharshagithub/progress-tracker/issues) with your Chrome version, extension version, affected hostname, and the steps to reproduce the problem. If you share a screenshot or backup excerpt, remove private URLs, notes, and code first.
