document.addEventListener('DOMContentLoaded', () => {
  const scanBtn = document.getElementById('scan-btn');
  const tabCurrent = document.getElementById('tab-current');
  const tabHistory = document.getElementById('tab-history');
  const viewCurrent = document.getElementById('view-current');
  const viewHistory = document.getElementById('view-history');
  const resultsContainer = document.getElementById('results-container');
  const historyContainer = document.getElementById('history-container');
  const loader = document.getElementById('loading-state');
  const canvas = document.getElementById('offscreen-canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  // Tab Switching
  tabCurrent.addEventListener('click', () => {
    tabCurrent.classList.add('active');
    tabHistory.classList.remove('active');
    viewCurrent.classList.remove('hidden');
    viewHistory.classList.add('hidden');
  });

  tabHistory.addEventListener('click', () => {
    tabHistory.classList.add('active');
    tabCurrent.classList.remove('active');
    viewHistory.classList.remove('hidden');
    viewCurrent.classList.add('hidden');
    renderHistory();
  });

  // Scan Logic
  scanBtn.addEventListener('click', async () => {
    showLoader(true);
    resultsContainer.innerHTML = '';
    
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) throw new Error("No active tab found");

      // Capture visible portion of the tab
      const dataUrl = await chrome.tabs.captureVisibleTab(null, { format: 'png' });
      
      const img = new Image();
      img.onload = async () => {
        canvas.width = img.width;
        canvas.height = img.height;
        ctx.drawImage(img, 0, 0);
        
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        let results = [];

        // Try Native BarcodeDetector (supports multiple)
        if ('BarcodeDetector' in window) {
          const detector = new BarcodeDetector({ formats: ['qr_code'] });
          const detections = await detector.detect(imageData);
          results = detections.map(d => d.rawValue);
        } else {
          // Fallback to jsQR (single detection)
          const code = jsQR(imageData.data, imageData.width, imageData.height);
          if (code) results.push(code.data);
        }

        if (results.length > 0) {
          // Deduplicate
          const uniqueResults = [...new Set(results)];
          displayResults(uniqueResults);
          saveToHistory(uniqueResults);
        } else {
          resultsContainer.innerHTML = '<div class="placeholder">No QR codes found in this view.</div>';
        }
        showLoader(false);
      };
      img.onerror = () => {
        resultsContainer.innerHTML = '<div class="placeholder">Failed to process image.</div>';
        showLoader(false);
      };
      img.src = dataUrl;

    } catch (err) {
      console.error(err);
      resultsContainer.innerHTML = `<div class="placeholder">Error: ${err.message}</div>`;
      showLoader(false);
    }
  });

  function showLoader(show) {
    if (show) {
      loader.classList.remove('hidden');
      resultsContainer.classList.add('hidden');
    } else {
      loader.classList.add('hidden');
      resultsContainer.classList.remove('hidden');
    }
  }

  function displayResults(results) {
    resultsContainer.innerHTML = '';
    results.forEach(text => {
      const card = createResultCard(text);
      resultsContainer.appendChild(card);
    });
  }

  function createResultCard(text, timestamp = null) {
    const card = document.createElement('div');
    card.className = 'result-card';
    
    const isUrl = text.startsWith('http://') || text.startsWith('https://');
    const timeStr = timestamp ? new Date(timestamp).toLocaleTimeString() : 'Just now';

    card.innerHTML = `
      <div class="result-header">
        <span>${isUrl ? 'Link' : 'Text'}</span>
        <span>${timeStr}</span>
      </div>
      <div class="result-content">${escapeHtml(text)}</div>
      <div class="result-actions">
        <button class="action-btn copy-btn">Copy</button>
        ${isUrl ? `<button class="action-btn primary open-btn">Open</button>` : ''}
      </div>
    `;

    card.querySelector('.copy-btn').addEventListener('click', () => {
      navigator.clipboard.writeText(text);
      const btn = card.querySelector('.copy-btn');
      const originalText = btn.textContent;
      btn.textContent = 'Copied!';
      setTimeout(() => btn.textContent = originalText, 1500);
    });

    if (isUrl) {
      card.querySelector('.open-btn').addEventListener('click', () => {
        window.open(text, '_blank');
      });
    }

    return card;
  }

  async function saveToHistory(results) {
    const { history = [] } = await chrome.storage.local.get('history');
    
    results.forEach(text => {
      // Don't add duplicate text if it's already the most recent
      if (history.length > 0 && history[0].text === text) return;
      
      history.unshift({ text, timestamp: Date.now() });
    });

    // Limit to 10
    const limitedHistory = history.slice(0, 10);
    await chrome.storage.local.set({ history: limitedHistory });
  }

  async function renderHistory() {
    const { history = [] } = await chrome.storage.local.get('history');
    historyContainer.innerHTML = '';
    
    if (history.length === 0) {
      historyContainer.innerHTML = '<div class="empty-history">No history found.</div>';
      return;
    }

    history.forEach(item => {
      const card = createResultCard(item.text, item.timestamp);
      historyContainer.appendChild(card);
    });
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
});
