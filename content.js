chrome.runtime.onMessage.addListener((msg) => {
  if (msg.action === 'triggerCheck') {
    window.postMessage({ __upworkTrigger: true }, '*');
  }
});

window.addEventListener('message', async (event) => {
  if (event.source !== window || !event.data?.__upworkNotifier) return;
  const { jobs } = event.data;
  if (!Array.isArray(jobs) || jobs.length === 0) return;
  console.log(`[Upwork Notifier] Forwarding ${jobs.length} job(s) to background`);
  try {
    await chrome.runtime.sendMessage({ action: 'newJobs', jobs });
  } catch (_) {}
});
