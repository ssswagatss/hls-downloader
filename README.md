# HLS Downloader

A simple Chrome/Chromium browser extension to discover `.m3u8` HLS playlist URLs on the current page and download the stream by merging all segments into a single `.ts` file.

## Features

- Scans the active tab for `.m3u8` URLs
- Lists detected streams and their variants (resolution, bandwidth)
- Lets you choose a specific variant or default media playlist
- Downloads segments and merges into one `.ts` file inside the page
- Non-blocking toast notifications for actions and errors

## Installation (Chrome/Chromium)

1. Download or clone this repository.
2. Open Chrome and navigate to `chrome://extensions`.
3. Enable `Developer mode` (top-right toggle).
4. Click `Load unpacked` and select the folder `hls-downloader`.
5. The extension should appear with a popup.

## Usage

- Open a page with an HLS video (e.g., a site that streams over `.m3u8`).
- Click the extension icon to open the popup.
- Press `Scan` to find `.m3u8` URLs.
- Optionally click `Load qualities` on an entry to fetch variant playlists and choose a resolution.
- Click `Download` to merge and download the stream as a `.ts` file.

Notes:

- Some streams are encrypted or use unusual playlist formats; those may fail.
- Long videos may consume a lot of memory while merging segments.
- Downloads are triggered from the page context; ensure the tab remains active.

## Development

- Files:
  - `manifest.json` — Extension manifest
  - `popup.html` — Popup UI
  - `popup.js` — Popup logic and content-script execution

### Run locally

- Follow the installation steps above (`Load unpacked`).
- Make changes to files; reload the extension from `chrome://extensions`.
- Use the popup to test.

## License

This project is licensed under the MIT License — see `LICENSE` for details.

## Contributing

Contributions are welcome! Please read `CONTRIBUTING.md` and `CODE_OF_CONDUCT.md` before submitting PRs.

## Security

If you discover a security issue, please review and follow `SECURITY.md`.

## Changelog

See `CHANGELOG.md` for notable changes and release notes.
