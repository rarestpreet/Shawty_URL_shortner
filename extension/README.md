# 🔌 Shawty URL Shortener - Chrome Extension (Manifest V3)

Production-ready Chrome extension that automatically detects qualifying URLs copied from webpages or clipboard, unifies them into a single validation and shortening pipeline, creates instant short links via the Shawty backend, and provides a rich popup with source attribution and history.

---

## 🏗️ Architecture

```
extension/
├── manifest.json                  # Manifest V3 configuration (with offscreen & clipboard permissions)
├── background/
│   └── service-worker.js         # Central coordinator & Common Pipeline executor
├── content/
│   └── content.js                # Flow 1: Webpage copy event listener
├── offscreen/
│   ├── offscreen.html            # Offscreen DOM context for clipboard access in MV3
│   └── offscreen.js              # Flow 2: Periodic clipboard watcher & privacy filter
├── popup/
│   ├── popup.html                # Modern glassmorphic popup UI with source badges
│   ├── popup.css                 # Dark mode styling & micro-animations
│   └── popup.js                  # Explicit 1-click copy, source attribution, history
├── services/
│   ├── url-validator.js          # Centralized URL validator (isValidLongUrl, min length >= 35)
│   └── shortening-api.js         # Isolated backend API client (POST /api/shorten)
├── utils/
│   ├── deduplication.js          # Cross-channel deduplication window (5s)
│   └── storage.js                # State management & chrome.storage wrapper
└── icons/
    ├── icon16.png                # Toolbar & context menu icon
    ├── icon32.png                # Standard display icon
    ├── icon48.png                # Management page icon
    └── icon128.png               # Web store & notification icon
```

---

## ⚡ How It Works

### Flow 1: Webpage Copy Event (`content/content.js`)
1. Listens for standard `copy` events in the webpage.
2. Extracts selected text from the DOM window selection or active input/textarea.
3. Sends candidate string to the service worker.
4. Content scripts never call external shortening APIs directly.

### Flow 2: Periodic Clipboard Analysis (`offscreen/offscreen.js`)
1. In Manifest V3, background workers lack direct DOM clipboard access. An offscreen document (`chrome.offscreen`) is used to observe the clipboard.
2. Periodically reads the latest clipboard value at a reasonable 6-second interval (within 5–10s requirement).
3. Compares current clipboard value with previous value; skips if unchanged.
4. **Privacy First**: Discards non-URLs immediately in memory. Only sends qualifying long URLs to the service worker.

---

## 🔄 Common URL Pipeline

Both copy events (Flow 1) and clipboard detection (Flow 2), along with Context Menu and Manual popup input, converge into the identical central pipeline:

```
Input text
   ↓
Normalize/trim
   ↓
Check valid URL (isValidLongUrl)
   ↓
Only allow http:// and https://
   ↓
Check minimum URL length (≥ 35 chars)
   ↓
Deduplicate recently processed URLs (5s window)
   ↓
Call Shawty shortening API
   ↓
Receive shortened URL
   ↓
Notify / update extension UI
```

### Validation Function (`services/url-validator.js`)
`isValidLongUrl(text, minLength = 35)`:
- Trims whitespace and rejects internal whitespace
- Validates minimum character length threshold ($\ge 35$)
- Uses `new URL()` parser
- Strictly permits only `http:` and `https:`
- Rejects known shorteners to avoid recursive loops
- Returns boolean `true`/`false`

---

## 🔒 Privacy & Security

- **Zero Arbitrary Storage**: Clipboard contents are never persistently stored.
- **Immediate Discard**: Non-URL clipboard contents are discarded in memory immediately.
- **No Unsolicited API Calls**: Non-qualifying text is never transmitted to the backend.
- **No Address-bar/DevTools Interception**: Extension does not monitor browser chrome or developer tools.
- **Explicit User Action**: Does **NOT** automatically overwrite the user's clipboard with the shortened URL. The user explicitly clicks **"Copy"** in the popup or toast notification.

---

## 📋 Popup UI Features (`popup/`)

- **Status & Source Badge**: Displays where the URL originated:
  - `[Page Copy]` (Webpage copy event)
  - `[Clipboard]` (Clipboard watcher)
  - `[Manual Input]` (Popup input box)
  - `[Context Menu]` (Right-click menu)
- **Detected URL**: Full original long URL display.
- **Shortened URL**: Monospace short link with dedicated **Copy** button.
- **URL Expiration**: Displays 3-day rolling expiration info (extended on each click).
- **Your URLs History**: Preserves the 25 most recent links with source badges and 1-click copy buttons.
- **Settings Drawer**: Allows toggling auto-detection and customizing the backend API URL.

---

## 🖱️ Context Menu

Right-click options available anywhere:
- **"Shorten this link with Shawty"** (on hyperlinks)
- **"Shorten selected URL with Shawty"** (on selected text)
- **"Shorten current page URL with Shawty"** (on page)

For clicked hyperlinks, the extension extracts the native target URL directly from the context menu event.

---

## 🚀 How to Install and Test Locally

1. Open Google Chrome, Brave, or Edge and go to `chrome://extensions/`.
2. Turn ON **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select the directory:
   ```
   /home/rarestpreet/Projects/projects/UrlShortner/extension
   ```
5. Pin **Shawty** to your browser toolbar!
