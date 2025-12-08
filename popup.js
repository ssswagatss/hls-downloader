const scanBtn = document.getElementById('scan');
const statusEl = document.getElementById('status');
const urlsContainer = document.getElementById('urls');

scanBtn.addEventListener('click', scanForHls);

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function scanForHls() {
  statusEl.textContent = 'Scanning for .m3u8 URLs...';
  urlsContainer.innerHTML = '';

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

    if (!hlsUrls.length) {
      statusEl.textContent = 'No .m3u8 URLs found. Try playing the video, then scan again.';
      return;
    }

    statusEl.textContent = `Found ${hlsUrls.length} HLS URL(s).`;
    renderUrlList(hlsUrls);
  } catch (err) {
    console.error(err);
    statusEl.textContent = 'Error while scanning (see console).';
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

    const select = document.createElement('select');
    select.style.marginLeft = '6px';
    select.disabled = true;

    const downloadBtn = document.createElement('button');
    downloadBtn.textContent = 'Download';
    downloadBtn.style.marginLeft = '6px';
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
          variants.forEach((v) => {
            const opt = document.createElement('option');
            opt.value = v.url;
            const bw = v.bandwidth ? `${Math.round(v.bandwidth / 1000)} kbps` : 'unknown';
            const res = v.resolution || 'auto';
            opt.textContent = `${res} • ${bw}`;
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
    wrapper.appendChild(loadBtn);
    wrapper.appendChild(select);
    wrapper.appendChild(downloadBtn);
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
            const bandwidth = bwMatch ? parseInt(bwMatch[1], 10) : 0;
            const resolution = resMatch ? resMatch[1] : undefined;
            let j = i + 1;
            while (j < lines.length && (!lines[j].trim() || lines[j].trim().startsWith('#'))) j++;
            if (j < lines.length) {
              const variantUrl = new URL(lines[j].trim(), url).toString();
              variants.push({ bandwidth, resolution, url: variantUrl });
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

        // Master playlist: choose highest bandwidth variant
        if (text.includes('#EXT-X-STREAM-INF')) {
          const lines = text.split('\n');
          const variants = [];

          for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            if (line.startsWith('#EXT-X-STREAM-INF')) {
              const bwMatch = line.match(/BANDWIDTH=(\d+)/);
              const bandwidth = bwMatch ? parseInt(bwMatch[1], 10) : 0;

              // Next non-comment line is the variant URL
              let j = i + 1;
              while (j < lines.length && (!lines[j].trim() || lines[j].trim().startsWith('#'))) {
                j++;
              }
              if (j < lines.length) {
                const variantUrl = new URL(lines[j].trim(), url).toString();
                variants.push({ bandwidth, url: variantUrl });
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

          variants.sort((a, b) => b.bandwidth - a.bandwidth);
          console.log('[HLS Downloader] Using highest bandwidth variant:', variants[0]);
          return variants[0].url;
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
        alert('HLS Downloader: Starting download in this tab. This may take a while for long videos.');
        await downloadHls(m3u8Url, safeName);
        alert('HLS Downloader: Download triggered.');
      } catch (e) {
        console.error('[HLS Downloader] Error:', e);
        alert('HLS Downloader error: ' + e.message);
      }
    },
    args: [m3u8Url, selectEl && !selectEl.disabled ? selectEl.value : undefined],
  });
}
