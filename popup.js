async function render() {
  const root = document.getElementById('root');
  const data = await chrome.storage.local.get(['lastCheck', 'lastNewCount', 'recentJobs', 'nextInterval', 'feedUrl']);
  const { lastCheck, lastNewCount = 0, recentJobs = [], nextInterval, feedUrl } = data;

  chrome.action.setBadgeText({ text: '' });
  if (feedUrl) document.getElementById('feedLink').href = feedUrl;

  const lastCheckStr = lastCheck ? new Date(lastCheck).toLocaleTimeString() : 'Never';

  let html = `<div class="stats">
    <div class="stat">
      <span class="stat-label">Last check</span>
      <span class="stat-value">${escHtml(lastCheckStr)}</span>
    </div>
    <div class="stat">
      <span class="stat-label">New jobs found</span>
      <span class="stat-value">${lastNewCount}</span>
    </div>
    ${nextInterval ? `<div class="stat">
      <span class="stat-label">Next check</span>
      <span class="stat-value">~${nextInterval} min</span>
    </div>` : ''}
  </div>`;

  if (recentJobs.length > 0) {
    html += '<div class="section-title">Latest new jobs</div><div class="jobs">';
    for (const job of recentJobs) {
      html += `<div class="job-item"${job.url ? ` data-url="${escHtml(job.url)}"` : ''}>
        <div class="job-title">${escHtml(job.title)}</div>
        <div class="job-meta">
          ${job.budget ? `<span class="job-budget">${escHtml(job.budget)}</span>` : ''}
          ${job.proposals ? `<span>${escHtml(job.proposals)} proposals</span>` : ''}
          ${job.location ? `<span>${escHtml(job.location)}</span>` : ''}
        </div>
      </div>`;
    }
    html += '</div>';
  } else if (lastCheck) {
    html += '<div class="empty">No new jobs in the last check</div>';
  } else {
    html += '<div class="empty">No checks yet — click Check Now or wait for the next interval.</div>';
  }

  root.innerHTML = html;

  root.querySelectorAll('.job-item[data-url]').forEach(el => {
    el.addEventListener('click', () => chrome.tabs.create({ url: el.dataset.url }));
  });
}

document.getElementById('checkBtn').addEventListener('click', async () => {
  const btn = document.getElementById('checkBtn');
  btn.disabled = true;
  btn.textContent = 'Checking…';
  try {
    await chrome.runtime.sendMessage({ action: 'checkNow' });
  } catch (_) {}
  await render();
  btn.disabled = false;
  btn.textContent = 'Check Now';
});

function escHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

render();
