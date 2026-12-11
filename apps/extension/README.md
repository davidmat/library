# @library/extension

Chrome extension: one-click save with page capture, the post-save confirmation, and highlighting on the live page.

## Install

Each deploy attaches a build to its GitHub Actions run: `inkandwit-extension-production` (or `-staging`). Download it, unzip it, open `chrome://extensions`, turn on Developer mode and choose **Load unpacked**. Sign in to the web app once in the same Chrome profile; the extension uses that session.

## Use

- Click the toolbar button (or press Alt+Shift+S) to save the page. A card confirms it and offers Collections and a note, then goes away.
- On a saved page, select text and click **Highlight**. Highlights made in the reader show on the page; those that can no longer be found are listed in a panel.

## Layout

- `src/background.ts`: the service worker. Saves, talks to the API, keeps the index of saved pages (`src/page-index.ts`).
- `src/content.ts`: the content script. Captures the page (`src/capture.ts`), draws highlights (`src/live-text.ts`) and shows the interface (`src/ui.ts`).
- `build.ts`: bundles into `dist/`; `API_URL` and `WEB_URL` choose the environment (production by default).
- `test/`: browser tests in headless Chromium against a stand-in API (`test/fake-api.ts`) and fixture pages.

Decisions 113 to 123 in `docs/decisions.md` explain the choices.
