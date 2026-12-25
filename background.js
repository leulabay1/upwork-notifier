const UPWORK_URL = 'https://www.upwork.com/nx/find-work/most-recent';
// Some Upwork accounts use /nx/s/find-work/ instead of /nx/find-work/
const UPWORK_S_URL = 'https://www.upwork.com/nx/s/find-work/most-recent';
const FEED_TAB_PATTERNS = [
  'https://www.upwork.com/nx/find-work/most-recent*',
  'https://www.upwork.com/nx/find-work/saved-jobs*',
  'https://www.upwork.com/nx/s/find-work/most-recent*',
  'https://www.upwork.com/nx/s/find-work/saved-jobs*'
];
// Upwork's request for the Most Recent feed
const FEED_REQUEST_PATTERN = 'https://www.upwork.com/api/graphql/v1?alias=gql-query-mostrecentrecommendationsfeed*';

function feedUrlFor(url) {
  return url.includes('/nx/s/') ? UPWORK_S_URL : UPWORK_URL;
}

function getRandomInterval() {
  return Math.floor(Math.random() * 6) + 5; // 5–10 inclusive
}

async function setupAlarm() {
  const minutes = getRandomInterval();
  await chrome.storage.local.set({ nextInterval: minutes });
  await chrome.alarms.clear('jobCheck');
  chrome.alarms.create('jobCheck', { delayInMinutes: minutes });
  console.log(`[Upwork Notifier] Next check in ${minutes} min`);
}

async function triggerCheck() {
  const { nextInterval = 7 } = await chrome.storage.local.get('nextInterval');
  await chrome.storage.local.set({ checkInterval: nextInterval });

  const tabs = await chrome.tabs.query({ url: FEED_TAB_PATTERNS });
  if (tabs.length > 0) {
    // Prefer a tab already on the feed over one on Saved Jobs
    const tab = tabs.find(t => t.url.includes('/most-recent')) || tabs[0];
    const feedUrl = feedUrlFor(tab.url);
    await chrome.storage.local.set({ feedUrl });
    try {
      await chrome.tabs.sendMessage(tab.id, { action: 'triggerCheck' });
    } catch (_) {
      if (tab.url.includes('/most-recent')) chrome.tabs.reload(tab.id);
      else chrome.tabs.update(tab.id, { url: feedUrl });
    }
  } else {
    const { feedUrl = UPWORK_URL } = await chrome.storage.local.get('feedUrl');
    const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
    if (windows.length > 0) {
      chrome.tabs.create({ url: feedUrl, active: false, windowId: windows[0].id });
    } else {
      chrome.windows.create({ url: feedUrl, focused: false });
    }
  }

  setupAlarm();
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'jobCheck') triggerCheck();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'checkNow') {
    triggerCheck().then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.action === 'newJobs') {
    if (sender.url) chrome.storage.local.set({ feedUrl: feedUrlFor(sender.url) });
    handleNewJobs(msg.jobs).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.action === 'testEmail') {
    chrome.storage.sync.get('emailConfig').then(({ emailConfig = {} }) => {
      const { serviceId, templateId, publicKey, recipientEmail } = emailConfig || {};
      if (!serviceId || !templateId || !publicKey || !recipientEmail) {
        sendResponse({ ok: false, error: 'Email not fully configured' });
        return;
      }
      sendEmail(emailConfig, [{
        title: 'Test — Upwork Notifier is working',
        ciphertext: null,
        proposalsTier: '',
        client: {}
      }])
        .then(() => sendResponse({ ok: true }))
        .catch(e => sendResponse({ ok: false, error: e.message }));
    });
    return true;
  }
});

// Read the feed response in the browser itself, because the page hooks in
// content-main.js miss it on newer pages. The page still gets it unchanged.
chrome.webRequest.onBeforeRequest.addListener((details) => {
  const filter = chrome.webRequest.filterResponseData(details.requestId);
  const decoder = new TextDecoder('utf-8');
  let text = '';

  filter.ondata = (event) => {
    filter.write(event.data);
    text += decoder.decode(event.data, { stream: true });
  };
  filter.onstop = () => {
    filter.close();
    text += decoder.decode();
    let jobs;
    try {
      jobs = JSON.parse(text)?.data?.mostRecentRecommendationsFeed?.results;
    } catch (_) {} // e.g. a 403 page
    if (!Array.isArray(jobs) || jobs.length === 0) {
      console.log('[Upwork Notifier] Feed response had no jobs, ignored');
      return;
    }
    console.log(`[Upwork Notifier] Read ${jobs.length} job(s) from feed response`);
    handleNewJobs(jobs).catch(e => console.error('[Upwork Notifier] Error handling jobs:', e));
  };
  filter.onerror = () => console.error('[Upwork Notifier] Could not read feed response:', filter.error);
}, { urls: [FEED_REQUEST_PATTERN] }, ['blocking']);

// The same response can arrive from both the page hooks and the listener above
let lastCapture = { key: '', time: 0 };

function isRepeatCapture(jobs) {
  const key = jobs.map(j => j.uid || j.ciphertext).join();
  const now = Date.now();
  const repeat = key === lastCapture.key && now - lastCapture.time < 5000;
  if (!repeat) lastCapture = { key, time: now };
  return repeat;
}

async function handleNewJobs(jobs) {
  if (isRepeatCapture(jobs)) return;

  const { lastCheck: prevCheck } = await chrome.storage.local.get('lastCheck');
  const { filters = {}, emailConfig = {} } = await chrome.storage.sync.get(['filters', 'emailConfig']);

  const now = Date.now();
  // Cutoff = time of last check; first run falls back to 10 min ago
  const cutoffMs = prevCheck || (now - 10 * 60 * 1000);

  const recent = jobs.filter(j => {
    if (!j.publishedOn) return true;
    const t = new Date(j.publishedOn).getTime();
    return !isNaN(t) && t >= cutoffMs;
  });

  console.log(`[Upwork Notifier] ${jobs.length} total, ${recent.length} posted since last check`);

  const filtered = applyFilters(recent, filters);

  // Always record the check time regardless of results
  await chrome.storage.local.set({ lastCheck: now, lastNewCount: filtered.length });

  if (filtered.length === 0) return;

  const recentJobs = filtered.slice(0, 5).map(j => ({
    title: j.title,
    budget: formatBudget(j),
    proposals: j.proposalsTier || '',
    location: j.client?.location?.country || '',
    url: j.ciphertext ? `https://www.upwork.com/jobs/${j.ciphertext}` : ''
  }));

  await chrome.storage.local.set({ recentJobs });

  chrome.action.setBadgeText({ text: String(filtered.length) });
  chrome.action.setBadgeBackgroundColor({ color: '#14a800' });

  chrome.notifications.create(`jobs-${Date.now()}`, {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: `${filtered.length} new Upwork job${filtered.length > 1 ? 's' : ''}`,
    message: filtered.slice(0, 3).map(j => j.title).join('\n')
  });

  if (emailConfig.serviceId && emailConfig.templateId && emailConfig.publicKey && emailConfig.recipientEmail) {
    sendEmail(emailConfig, filtered).catch(e =>
      console.error('[Upwork Notifier] Email error:', e)
    );
  }
}

// Upwork sends money either as a plain number (30) or, on newer pages,
// as an object ({ source: "30.0", parsedValue: 30 }).
function toNumber(value) {
  if (value && typeof value === 'object') return value.parsedValue ?? parseFloat(value.source);
  return value;
}

function hourlyRange(job) {
  return { min: toNumber(job.hourlyBudget?.min), max: toNumber(job.hourlyBudget?.max) };
}

function applyFilters(jobs, filters) {
  let result = jobs;

  if (filters.include) {
    const terms = filters.include.toLowerCase().split(',').map(t => t.trim()).filter(Boolean);
    if (terms.length) {
      result = result.filter(j => {
        const text = `${j.title} ${j.description || ''}`.toLowerCase();
        return terms.some(t => text.includes(t));
      });
    }
  }

  if (filters.exclude) {
    const terms = filters.exclude.toLowerCase().split(',').map(t => t.trim()).filter(Boolean);
    if (terms.length) {
      result = result.filter(j => {
        const text = `${j.title} ${j.description || ''}`.toLowerCase();
        return !terms.some(t => text.includes(t));
      });
    }
  }

  if (filters.jobType && filters.jobType !== 'both') {
    const isHourly = j => {
      const { min, max } = hourlyRange(j);
      if (min > 0 || max > 0) return true;
      // Hourly jobs without a listed rate have type 2, a 0/0 rate and no fixed price
      return j.type === 2 && !(toNumber(j.amount?.amount) > 0);
    };
    if (filters.jobType === 'hourly') result = result.filter(isHourly);
    if (filters.jobType === 'fixed') result = result.filter(j => !isHourly(j));
  }

  if (filters.minRate) {
    const min = parseFloat(filters.minRate);
    if (!isNaN(min)) {
      result = result.filter(j => {
        const range = hourlyRange(j);
        const rate = range.max || range.min;
        return !rate || rate >= min; // 0 means no rate listed
      });
    }
  }

  if (filters.maxRate) {
    const max = parseFloat(filters.maxRate);
    if (!isNaN(max)) {
      result = result.filter(j => {
        const range = hourlyRange(j);
        const rate = range.min || range.max;
        return !rate || rate <= max;
      });
    }
  }

  if (filters.minClientSpent) {
    const minSpent = parseFloat(filters.minClientSpent);
    if (!isNaN(minSpent)) {
      result = result.filter(j => {
        const ts = j.client?.totalSpent;
        const spent = typeof ts === 'number' ? ts : (ts?.amount || 0);
        return spent >= minSpent;
      });
    }
  }

  return result;
}

async function sendEmail(emailConfig, jobs) {
  const { serviceId, templateId, publicKey, recipientEmail } = emailConfig;
  const count = jobs.length;
  const subject = `${count} new Upwork job${count > 1 ? 's' : ''} found`;

  const message = jobs.map((j, i) => {
    const budget = formatBudget(j);
    const url = j.ciphertext ? `https://www.upwork.com/jobs/${j.ciphertext}` : '';
    const lines = [`${i + 1}. ${j.title}`];
    if (budget) lines.push(`   Budget: ${budget}`);
    if (j.proposalsTier) lines.push(`   Proposals: ${j.proposalsTier}`);
    if (j.client?.location?.country) lines.push(`   Client: ${j.client.location.country}`);
    if (url) lines.push(`   ${url}`);
    return lines.join('\n');
  }).join('\n\n---\n\n');

  const resp = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      service_id: serviceId,
      template_id: templateId,
      user_id: publicKey,
      template_params: { to_email: recipientEmail, subject, message }
    })
  });

  if (!resp.ok) throw new Error(`EmailJS ${resp.status}: ${await resp.text()}`);
  console.log('[Upwork Notifier] Email sent via EmailJS');
}

function formatBudget(job) {
  const { min, max } = hourlyRange(job);
  if (min > 0 || max > 0) {
    if (min && max) return `$${min}–$${max}/hr`;
    if (max) return `Up to $${max}/hr`;
    if (min) return `From $${min}/hr`;
  }
  const fixed = toNumber(job.amount?.amount);
  if (fixed > 0) return `$${fixed}`;
  return '';
}

setupAlarm();
