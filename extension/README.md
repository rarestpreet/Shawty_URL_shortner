# 🔌 Shawty URL Shortener - Chrome Extension (Manifest V3)

Production-ready Chrome extension that automatically detects qualifying URLs copied from webpages, generates shortened links via the Shawty backend service, displays non-intrusive desktop notifications, and manages link history with 3-day rolling expiration.

---

## 🏗️ Architecture

```
extension/
├── manifest.json                  # Manifest V3 configuration
├── background/
│   └── service-worker.js         # Central coordinator (ES module)
├── content/
│   └── content.js                # In-page copy listener & link detector
├── popup/
│   ├── popup.html                # Modern glassmorphic popup UI
│   ├── popup.css                 # Dark mode styling & micro-animations
│   └── popup.js                  # History, 1-click copy, manual shortening
├── services/
│   └── api.js                    # Isolated backend HTTP client
├── utils/
│   ├── url-validator.js          # Deterministic URL validation & length check
│   └── storage.js                # State management & chrome.storage wrapper
└── icons/
    ├── icon16.png                # Toolbar & context menu icon
    ├── icon32.png                # Standard display icon
    ├── icon48.png                # Management page icon
    └── icon128.png               # Web store & notification icon
```

---

## ⚡ How It Works

### 1. Copy Detection (`content/content.js`)
- Captures normal `copy` events (Ctrl+C, Cmd+C, or copy button).
- Deterministically verifies:
  1. Input is non-empty string without whitespace.
  2. Length $\ge 35$ characters (`MIN_URL_LENGTH`). Short strings are rejected immediately without network requests.
  3. Syntactically valid `http://` or `https://` URL with a valid domain/TLD or IP host.
- Debounces repeated copy events (2-second window).
- Dispatches qualifying URLs to the background service worker.

### 2. Context Menu Shortening (`background/service-worker.js`)
- Registers native browser context menu actions on links and selections:
  - Right-click on any hyperlink $\rightarrow$ **"Shorten this link with Shawty"**
  - Right-click on selected URL text $\rightarrow$ **"Shorten selected URL with Shawty"**
- Reads the actual `href` target directly from browser APIs (even if anchor text is generic, e.g. "Click here").

### 3. Backend Integration & Deduplication
- Sends request to `POST http://localhost:8080/api/shorten`.
- Prevents duplicate requests using in-memory request tracking.
- Reuses existing active short links for identical URLs.

### 4. Non-Intrusive Notifications & Badge
- Displays a native desktop notification:
  > *"Why don't you try this shortened URL?*  
  > *`http://localhost:8080/aB12cD`*  
  > *Click the extension icon to view or copy it!"*
- Updates extension icon badge with a green `✓` indicator.
- Never interrupts the webpage or forces popup windows.

### 5. Popup & History Management (`popup/`)
- Displays the **Latest Shortened URL** with 1-click clipboard copy.
- Displays full URL metadata and rolling expiration:
  - **Initial Lifetime**: 3 days (`createdAt + 72h`).
  - **Rolling Extension**: Every successful click extends the expiration by another 3 days (`lastClick + 72h`).
- **Your URLs History**: Preserves the 25 most recent links shortened by the user.
- **Manual Input**: Quick shorten box for directly pasting URLs in the popup.
- **Settings**: Toggle auto-detection on/off or configure a custom backend URL.

---

## 🚀 How to Install and Test Locally

### In Google Chrome / Brave / Chromium:
1. Open your browser and navigate to `chrome://extensions/`.
2. Enable **Developer mode** using the toggle switch in the top right corner.
3. Click the **Load unpacked** button.
4. Select the `extension/` folder from this project:
   ```
   /home/rarestpreet/Projects/projects/UrlShortner/extension
   ```
5. The **Shawty - Automatic URL Shortener** extension is now installed and active!
6. Click the extension puzzle icon in your browser toolbar and pin **Shawty** for easy access.

---

## 🧪 Testing Scenarios

1. **Copying a Long URL (≥ 35 chars):**
   - Highlight and copy: `https://developer.mozilla.org/en-US/docs/Web/API/Clipboard_API`
   - Observe the desktop notification appear and the extension badge display `✓`.
   - Click the extension icon: the popup immediately shows the shortened URL, expiration date, and copy button.

2. **Copying a Short URL (< 35 chars):**
   - Copy: `https://google.com` (18 chars).
   - Nothing happens (no network requests, no notification).

3. **Copying Normal Text:**
   - Copy: `this is a very long sentence with several slashes / in / the / middle`
   - Deterministic validation rejects it locally.

4. **Right-Click Link Shortening:**
   - Right-click any link on a webpage $\rightarrow$ click **"Shorten this link with Shawty"**.
