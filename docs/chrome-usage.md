# Using HLS Downloader in Chrome/Chromium

This guide explains how to install and use the extension in Chrome and other Chromium-based browsers (Brave, Edge, Vivaldi, Opera).

## Install the extension

1. Download or clone the repository to your computer.
2. Open your browser's extensions page:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
   - Vivaldi: `vivaldi://extensions`
3. Enable `Developer mode` (toggle in the top-right).
4. Click `Load unpacked` and select the folder containing `manifest.json` (e.g., `hls-downloader`).
5. The extension will load and show up in your toolbar.

## Use the extension

- Navigate to a page that plays video via HLS (`.m3u8`).
- Click the extension icon to open the popup.
- Click `Scan` to search the tab for `.m3u8` URLs.
- For each URL:
  - Click `Load qualities` to fetch variants (resolution, bandwidth, codecs).
  - Choose a desired variant in the dropdown, or use the default.
  - Click `Download` to start merging segments and trigger a `.ts` download.

## Tips and limitations

- Some sites protect streams (DRM, encryption); downloading will fail for those.
- Long streams may take time and use significant memory while merging.
- Keep the tab open and active during download; switching tabs can pause execution.
- Audio-only variants are labeled and may produce smaller files.

## Troubleshooting

- If `Scan` finds nothing, play the video for a few seconds and try again.
- Open DevTools (F12) and check the console for errors logged by the extension.
- Reload the extension from the extensions page after making code changes.

## Uninstall

- Remove the extension from the extensions page or disable it temporarily.
