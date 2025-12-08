const scanBtn = document.getElementById('scan');
const statusEl = document.getElementById('status');
const urlsContainer = document.getElementById('urls');
// Maintain a set of URLs we've already shown/downloaded this session
const seenUrls = new Set();

scanBtn.addEventListener('click', scanForHls);

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function scanForHls() {
  // Prevent concurrent scans and clear old content immediately
  scanBtn.disabled = true;
  statusEl.textContent = 'Scanning for .m3u8 URLs...';
  // Use replaceChildren to clear and detach any lingering nodes/listeners
  urlsContainer.replaceChildren();

  const tab = await getActiveTab();
  if (!tab) {
    statusEl.textContent = 'No active tab.';
    return;
  }

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        // Runs in the page context
        const found = new Set();

        // 1) Existing loaded resources
        try {
          const entries = performance.getEntriesByType('resource');
          entries.forEach((e) => {
            if (typeof e.name === 'string' && e.name.includes('.m3u8')) {
              found.add(e.name);
            }
          });
        } catch (e) {
          // ignore
        }

        // 2) Also look at <link>, <script>, etc. just in case
        const allEls = Array.from(document.querySelectorAll('video, source, a, link, script'));
        allEls.forEach((el) => {
          ['src', 'href', 'data-src'].forEach((attr) => {
            const v = el.getAttribute && el.getAttribute(attr);
            if (typeof v === 'string' && v.includes('.m3u8')) {
              found.add(v);
            }
          });
        });

        return Array.from(found);
      },
    });

    const hlsUrls = (results[0] && results[0].result) || [];
    // Only show URLs not seen before in this popup session
    const newUrls = hlsUrls.filter((u) => !seenUrls.has(u));

    if (!newUrls.length) {
      statusEl.textContent = 'No new .m3u8 URLs. Try playing the video, then scan again.';
      return;
    }

    statusEl.textContent = `Found ${newUrls.length} new HLS URL(s).`;
    // Fresh render after clearing
    renderUrlList(newUrls);
    // Mark them as seen for subsequent scans
    newUrls.forEach((u) => seenUrls.add(u));
  } catch (err) {
    console.error(err);
    statusEl.textContent = 'Error while scanning (see console).';
  } finally {
    // Re-enable scan after completion
    scanBtn.disabled = false;
  }
}

function renderUrlList(urls) {
  urlsContainer.innerHTML = '';
  urls.forEach((url, index) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'url-item';

    const text = document.createElement('div');
    text.className = 'url-text';
    text.textContent = url;

    const loadBtn = document.createElement('button');
    loadBtn.textContent = 'Load qualities';
    loadBtn.className = 'btn btn-secondary';

    const select = document.createElement('select');
    select.className = 'select';
    select.disabled = true;

    const downloadBtn = document.createElement('button');
    downloadBtn.textContent = 'Download';
    downloadBtn.className = 'btn btn-primary';
    downloadBtn.addEventListener('click', () => startDownload(url, index, select));

    loadBtn.addEventListener('click', async () => {
      loadBtn.disabled = true;
      select.disabled = true;
      select.innerHTML = '';
      try {
        statusEl.textContent = `Fetching qualities for stream #${index + 1}...`;
        const variants = await getVariants(url);
        if (!variants || !variants.length) {
          // No master variants; enable select with single option
          const opt = document.createElement('option');
          opt.value = url;
          opt.textContent = 'Default (media playlist)';
          select.appendChild(opt);
          select.disabled = false;
        } else {
          const sorted = variants.slice().sort((a, b) => {
            const ah = a.resolution ? parseInt(a.resolution.split('x')[1], 10) : 0;
            const bh = b.resolution ? parseInt(b.resolution.split('x')[1], 10) : 0;
            if (bh !== ah) return bh - ah;
            return (b.bandwidth || 0) - (a.bandwidth || 0);
          });
          sorted.forEach((v) => {
            const opt = document.createElement('option');
            opt.value = v.url;
            const bw = v.bandwidth ? `${Math.round(v.bandwidth / 1000)} kbps` : 'unknown';
            const res = v.resolution || 'auto';
            const codecLabel = v.codecs ? v.codecs.split(',')[0] : 'codecs: n/a';
            opt.textContent = `${res} • ${bw} • ${codecLabel}` + (v.isVideo ? '' : ' (audio-only?)');
            select.appendChild(opt);
          });
          select.disabled = false;
        }
        statusEl.textContent = `Qualities loaded for stream #${index + 1}.`;
      } catch (e) {
        console.error('Error loading variants', e);
        statusEl.textContent = 'Error loading qualities (see console).';
      } finally {
        loadBtn.disabled = false;
      }
    });

    wrapper.appendChild(text);
    const actions = document.createElement('div');
    actions.className = 'actions';
    actions.appendChild(loadBtn);
    actions.appendChild(select);
    actions.appendChild(downloadBtn);

    wrapper.appendChild(actions);
    urlsContainer.appendChild(wrapper);
  });
}

async function getVariants(m3u8Url) {
  const tab = await getActiveTab();
  if (!tab) return [];

  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: async (url) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return [];
        const text = await res.text();
        if (!text.includes('#EXT-X-STREAM-INF')) return [];
        const lines = text.split('\n');
        const variants = [];
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i].trim();
          if (line.startsWith('#EXT-X-STREAM-INF')) {
            const bwMatch = line.match(/BANDWIDTH=(\d+)/);
            const resMatch = line.match(/RESOLUTION=(\d+x\d+)/);
            const codecsMatch = line.match(/CODECS=\"([^\"]+)\"/);
            const bandwidth = bwMatch ? parseInt(bwMatch[1], 10) : 0;
            const resolution = resMatch ? resMatch[1] : undefined;
            const codecs = codecsMatch ? codecsMatch[1] : undefined;
            const isVideo = !!(resolution || (codecs && /avc1|hev1|hvc1|vp9|av01/i.test(codecs)));
            let j = i + 1;
            while (j < lines.length && (!lines[j].trim() || lines[j].trim().startsWith('#'))) j++;
            if (j < lines.length) {
              const variantUrl = new URL(lines[j].trim(), url).toString();
              variants.push({ bandwidth, resolution, codecs, isVideo, url: variantUrl });
            }
          }
        }
        return variants;
      } catch (_) {
        return [];
      }
    },
    args: [m3u8Url],
  });
  return (results[0] && results[0].result) || [];
}

async function startDownload(m3u8Url, index, selectEl) {
  const tab = await getActiveTab();
  if (!tab) return;

  statusEl.textContent = `Starting download for stream #${index + 1}...`;

  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: async (m3u8Url, chosenVariantUrl) => {
      // All of this runs inside the page context

      async function resolveMediaPlaylist(url) {
        const res = await fetch(url);
        if (!res.ok) {
          throw new Error('Failed to fetch playlist: ' + res.status);
        }
        const text = await res.text();

        // Master playlist: choose best video variant
        if (text.includes('#EXT-X-STREAM-INF')) {
          const lines = text.split('\n');
          const variants = [];

          for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            if (line.startsWith('#EXT-X-STREAM-INF')) {
              const bwMatch = line.match(/BANDWIDTH=(\d+)/);
              const resMatch = line.match(/RESOLUTION=(\d+x\d+)/);
              const codecsMatch = line.match(/CODECS=\"([^\"]+)\"/);
              const bandwidth = bwMatch ? parseInt(bwMatch[1], 10) : 0;
              const resolution = resMatch ? resMatch[1] : undefined;
              const codecs = codecsMatch ? codecsMatch[1] : undefined;

              // Next non-comment line is the variant URL
              let j = i + 1;
              while (j < lines.length && (!lines[j].trim() || lines[j].trim().startsWith('#'))) {
                j++;
              }
              if (j < lines.length) {
                const variantUrl = new URL(lines[j].trim(), url).toString();
                const isVideo = !!(resolution || (codecs && /avc1|hev1|hvc1|vp9|av01/i.test(codecs)));
                variants.push({ bandwidth, resolution, codecs, isVideo, url: variantUrl });
              }
            }
          }

          if (!variants.length) {
            throw new Error('No variants found in master playlist.');
          }

          if (chosenVariantUrl) {
            const chosen = variants.find((v) => v.url === chosenVariantUrl);
            if (chosen) {
              console.log('[HLS Downloader] Using chosen variant:', chosen);
              return chosen.url;
            }
          }

          const videoVariants = variants.filter((v) => v.isVideo);
          const list = (videoVariants.length ? videoVariants : variants).slice();
          list.sort((a, b) => {
            const ah = a.resolution ? parseInt(a.resolution.split('x')[1], 10) : 0;
            const bh = b.resolution ? parseInt(b.resolution.split('x')[1], 10) : 0;
            if (bh !== ah) return bh - ah;
            return (b.bandwidth || 0) - (a.bandwidth || 0);
          });
          console.log('[HLS Downloader] Using best variant:', list[0]);
          return list[0].url;
        }

        // Already a media playlist
        return url;
      }

      async function downloadHls(url, fileName = 'video.ts') {
        // 1) Resolve to media playlist if needed
        const mediaUrl = await resolveMediaPlaylist(url);
        console.log('[HLS Downloader] Media playlist:', mediaUrl);

        // 2) Fetch media playlist
        const res = await fetch(mediaUrl);
        if (!res.ok) {
          throw new Error('Failed to fetch media playlist: ' + res.status);
        }
        const text = await res.text();

        // 3) Collect segment URLs
        const lines = text
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('#'));

        if (!lines.length) {
          throw new Error('No segments found. Might be encrypted or unusual playlist.');
        }

        const segmentUrls = lines.map((line) => new URL(line, mediaUrl).toString());
        console.log('[HLS Downloader] Segments found:', segmentUrls.length);

        // 4) Download segments sequentially (RAM-heavy for long videos)
        const buffers = [];
        for (let i = 0; i < segmentUrls.length; i++) {
          const segUrl = segmentUrls[i];
          console.log(`[HLS Downloader] Downloading segment ${i + 1}/${segmentUrls.length}`);
          const segRes = await fetch(segUrl);
          if (!segRes.ok) {
            throw new Error('Failed to fetch segment: ' + segUrl);
          }
          buffers.push(await segRes.arrayBuffer());
        }

        // 5) Merge into one Blob and trigger download
        const blob = new Blob(buffers, { type: 'video/mp2t' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = fileName;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          URL.revokeObjectURL(a.href);
          a.remove();
        }, 5000);
      }

      try {
        const safeName = 'hls_video_' + Date.now() + '.ts';
        function showToast(message, type = 'info', duration = 4000) {
          const containerId = '__hls_dl_toast_container__';
          let container = document.getElementById(containerId);
          if (!container) {
            container = document.createElement('div');
            container.id = containerId;
            container.style.position = 'fixed';
            container.style.zIndex = '2147483647';
            container.style.right = '16px';
            container.style.bottom = '16px';
            container.style.display = 'flex';
            container.style.flexDirection = 'column';
            container.style.gap = '8px';
            container.style.pointerEvents = 'none';
            document.body.appendChild(container);
          }

          const toast = document.createElement('div');
          toast.textContent = message;
          toast.style.pointerEvents = 'auto';
          toast.style.maxWidth = '360px';
          toast.style.padding = '10px 12px';
          toast.style.borderRadius = '6px';
          toast.style.boxShadow = '0 6px 16px rgba(0,0,0,0.2)';
          toast.style.color = '#111';
          toast.style.font = '14px/1.4 system-ui, -apple-system, Segoe UI, Roboto, Arial';
          toast.style.background = type === 'error' ? '#ffd6d6' : type === 'success' ? '#d7f7d9' : '#f0f4ff';
          toast.style.border = '1px solid ' + (type === 'error' ? '#ff9b9b' : type === 'success' ? '#85df8d' : '#b8c6ff');
          toast.style.opacity = '0';
          toast.style.transform = 'translateY(8px)';
          toast.style.transition = 'opacity 160ms ease, transform 160ms ease';

          container.appendChild(toast);
          requestAnimationFrame(() => {
            toast.style.opacity = '1';
            toast.style.transform = 'translateY(0)';
          });

          const hide = () => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(8px)';
            setTimeout(() => toast.remove(), 180);
          };

          const timeout = setTimeout(hide, duration);
          toast.addEventListener('click', () => {
            clearTimeout(timeout);
            hide();
          });
        }

        showToast('HLS Downloader: Starting download in this tab. This may take a while for long videos.', 'info', 5000);
        await downloadHls(m3u8Url, safeName);
        showToast('HLS Downloader: Download triggered.', 'success');
      } catch (e) {
        console.error('[HLS Downloader] Error:', e);
        function showToast(message, type = 'info', duration = 4500) {
          const containerId = '__hls_dl_toast_container__';
          let container = document.getElementById(containerId);
          if (!container) {
            container = document.createElement('div');
            container.id = containerId;
            container.style.position = 'fixed';
            container.style.zIndex = '2147483647';
            container.style.right = '16px';
            container.style.bottom = '16px';
            container.style.display = 'flex';
            container.style.flexDirection = 'column';
            container.style.gap = '8px';
            container.style.pointerEvents = 'none';
            document.body.appendChild(container);
          }

          const toast = document.createElement('div');
          toast.textContent = message;
          toast.style.pointerEvents = 'auto';
          toast.style.maxWidth = '360px';
          toast.style.padding = '10px 12px';
          toast.style.borderRadius = '6px';
          toast.style.boxShadow = '0 6px 16px rgba(0,0,0,0.2)';
          toast.style.color = '#111';
          toast.style.font = '14px/1.4 system-ui, -apple-system, Segoe UI, Roboto, Arial';
          toast.style.background = type === 'error' ? '#ffd6d6' : type === 'success' ? '#d7f7d9' : '#f0f4ff';
          toast.style.border = '1px solid ' + (type === 'error' ? '#ff9b9b' : type === 'success' ? '#85df8d' : '#b8c6ff');
          toast.style.opacity = '0';
          toast.style.transform = 'translateY(8px)';
          toast.style.transition = 'opacity 160ms ease, transform 160ms ease';

          container.appendChild(toast);
          requestAnimationFrame(() => {
            toast.style.opacity = '1';
            toast.style.transform = 'translateY(0)';
          });

          const hide = () => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(8px)';
            setTimeout(() => toast.remove(), 180);
          };

          const timeout = setTimeout(hide, duration);
          toast.addEventListener('click', () => {
            clearTimeout(timeout);
            hide();
          });
        }
        showToast('HLS Downloader error: ' + e.message, 'error');
      }
    },
    args: [m3u8Url, selectEl && !selectEl.disabled ? selectEl.value : undefined],
  });
}
