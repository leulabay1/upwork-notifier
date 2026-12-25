(function () {
  const TARGET = 'mostRecentRecommendationsFeed';
  // Used by the newer /nx/s/ pages: /api/graphql/v1?alias=gql-query-mostrecentrecommendationsfeed
  const TARGET_ALIAS = 'gql-query-mostrecentrecommendationsfeed';
  console.log('[Upwork Notifier] content-main.js loaded');

  // ── XHR interception ──────────────────────────────────────────────────────
  const OrigXHR = window.XMLHttpRequest;
  function PatchedXHR() {
    const xhr = new OrigXHR();
    let _url = '';
    const origOpen = xhr.open.bind(xhr);
    xhr.open = function (method, url, ...rest) {
      _url = url;
      console.log(`[Upwork Notifier] XHR intercepted: ${method.toUpperCase()} ${url}`);
      return origOpen(method, url, ...rest);
    };
    xhr.addEventListener('load', function () {
      const url = String(_url);
      if (url.includes(TARGET) || url.includes(TARGET_ALIAS)) {
        try {
          const data = JSON.parse(xhr.responseText);
          const jobs = data?.data?.mostRecentRecommendationsFeed?.results;
          if (Array.isArray(jobs)) {
            console.log(`[Upwork Notifier] XHR captured ${jobs.length} job(s):`, jobs.map(j => ({
              id: j.uid, title: j.title, publishedOn: j.publishedOn
            })));
            window.postMessage({ __upworkNotifier: true, jobs }, '*');
          }
        } catch (_) {}
      }
    });
    return xhr;
  }
  PatchedXHR.prototype = OrigXHR.prototype;
  window.XMLHttpRequest = PatchedXHR;

  // ── Worker / SharedWorker interception ───────────────────────────────────
  const WORKER_PATCH = `
    var __uwTarget = 'mostRecentRecommendationsFeed';
    var __uwOrig = self.fetch.bind(self);
    self.fetch = async function(input, init) {
      var response = await __uwOrig(input, init);
      var url = typeof input === 'string' ? input : (input && input.url || '');
      var body = (init && typeof init.body === 'string') ? init.body : '';
      if (url.includes(__uwTarget) || url.includes('/api/graphql') || body.includes(__uwTarget)) {
        response.clone().json().then(function(data) {
          var jobs = data && data.data && data.data.mostRecentRecommendationsFeed && data.data.mostRecentRecommendationsFeed.results;
          if (Array.isArray(jobs)) { self.postMessage({ __upworkNotifier: true, jobs: jobs }); }
        }).catch(function(){});
      }
      return response;
    };
  `;

  function makeWorkerBlob(scriptURL, isModule) {
    const absURL = new URL(String(scriptURL), location.href).href;
    const loader = isModule
      ? `import(${JSON.stringify(absURL)});`
      : `importScripts(${JSON.stringify(absURL)});`;
    return new Blob([WORKER_PATCH + '\n' + loader], { type: 'text/javascript' });
  }

  function relayWorkerMessages(port) {
    port.addEventListener('message', function (e) {
      if (e.data && e.data.__upworkNotifier) {
        console.log('[Upwork Notifier] Worker relayed ' + e.data.jobs.length + ' job(s)');
        window.postMessage(e.data, '*');
      }
    });
  }

  const OrigWorker = window.Worker;
  window.Worker = function (scriptURL, options) {
    const urlStr = String(scriptURL);
    // Blob-URL workers cannot importScripts another blob — pass through unmodified
    if (urlStr.startsWith('blob:')) {
      return new OrigWorker(scriptURL, options);
    }
    const isModule = !!(options && options.type === 'module');
    console.log('[Upwork Notifier] Worker created (' + (isModule ? 'module' : 'classic') + '):', urlStr.slice(0, 80));
    const blob = makeWorkerBlob(scriptURL, isModule);
    const worker = new OrigWorker(URL.createObjectURL(blob), options);
    relayWorkerMessages(worker);
    return worker;
  };
  window.Worker.prototype = OrigWorker.prototype;

  // ── Diagnostic: service worker messages ──────────────────────────────────
  if (navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener('message', function (e) {
      const s = JSON.stringify(e.data || '');
      if (s.includes('mostRecentRecommendationsFeed') || s.includes('"results"')) {
        console.log('[Upwork Notifier] Service Worker message contains job data:', e.data);
      }
    });
  }

  // ── Fetch interception ────────────────────────────────────────────────────
  const _fetch = window.fetch.bind(window);

  window.fetch = async function (input, init) {
    try{
      const response = await _fetch(input, init);
      const url = typeof input === 'string' ? input : (input?.url || '');
      console.log("===============================");
      console.log(`[Upwork Notifier] Fetch intercepted: ${url}`);
    
      const bodyStr = typeof init?.body === 'string' ? init.body : '';
      if (url.includes(TARGET) || url.includes('/api/graphql') || bodyStr.includes(TARGET)) {
        response.clone().json().then(data => {
          const jobs = data?.data?.mostRecentRecommendationsFeed?.results;
          if (Array.isArray(jobs)) {
            console.log(`[Upwork Notifier] Intercepted ${jobs.length} job(s):`, jobs.map(j => ({
              id: j.uid,
              title: j.title,
              publishedOn: j.publishedOn,
              budget: j.hourlyBudget?.min || j.hourlyBudget?.max ? `$${j.hourlyBudget.min}–$${j.hourlyBudget.max}/hr` : j.amount?.amount ? `$${j.amount.amount}` : 'N/A',
              proposals: j.proposalsTier,
              client: j.client?.location?.country
            })));
            window.postMessage({ __upworkNotifier: true, jobs }, '*');
          }
        }).catch(() => {});
      }
      return response;
    } catch (error) {
      console.error(`[Upwork Notifier] Fetch error: ${error}`);
      throw error;
    }
  };

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data?.__upworkTrigger) return;

    const savedTab = document.querySelector('[data-test="tab-saved-jobs"], [data-ev-tab="saved-jobs"]');
    const mostRecentTab = document.querySelector('[data-test="tab-most-recent"], [data-ev-tab="most-recent"]');

    if (!savedTab || !mostRecentTab) {
      console.log('[Upwork Notifier] Tab buttons not found on page');
      return;
    }

    console.log('[Upwork Notifier] Clicking Saved Jobs tab...');
    savedTab.click();

    setTimeout(() => {
      console.log('[Upwork Notifier] Clicking Most Recent tab...');
      mostRecentTab.click();
    }, 2000);
  });

  // ── Vuex store commit patching ──────────────────────────────────────────
  (function patchVuexWhenReady() {
    function tryPatch() {
      const el = document.querySelector('#__nuxt') || document.querySelector('#app');
      if (!el) return false;
      const vue = el.__vue__;
      if (!vue) return false;
      const store = vue.$store || (vue.$root && vue.$root.$store);
      if (!store || store.__upworkPatched) return false;
      store.__upworkPatched = true;
      const origCommit = store.commit.bind(store);
      store.commit = function (type, payload, opts) {
        if (payload && typeof payload === 'object') {
          let jobs = null;
          if (Array.isArray(payload) && payload.length > 0 && payload[0]?.uid) {
            jobs = payload;
          } else if (payload?.results && Array.isArray(payload.results) && payload.results[0]?.uid) {
            jobs = payload.results;
          }
          if (jobs) {
            console.log(`[Upwork Notifier] Vuex commit "${type}" — ${jobs.length} job(s)`);
            window.postMessage({ __upworkNotifier: true, jobs }, '*');
          }
        }
        return origCommit(type, payload, opts);
      };
      console.log('[Upwork Notifier] Vuex store patched');
      return true;
    }
    let attempts = 0;
    function poll() { if (tryPatch() || attempts++ > 30) return; setTimeout(poll, 200); }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', poll);
    } else { poll(); }
  })();

  // ── Nuxt HTTP client ($nuxt.$axios) patching ────────────────────────────
  (function patchNuxtHttp() {
    let attempts = 0;
    function tryPatch() {
      if (!window.$nuxt) return false;
      const axios = window.$nuxt.$axios ||
        (window.$nuxt.context && window.$nuxt.context.$axios);
      if (!axios || axios.__upworkPatched) return false;
      axios.__upworkPatched = true;
      const origRequest = axios.request.bind(axios);
      axios.request = function (config) {
        const p = origRequest(config);
        const url = (typeof config === 'string' ? config : config?.url) || '';
        const body = JSON.stringify(typeof config === 'string' ? {} : config?.data || {});
        if (url.includes(TARGET) || url.includes('/api/graphql') || body.includes(TARGET)) {
          p.then(resp => {
            const jobs = resp?.data?.data?.mostRecentRecommendationsFeed?.results;
            if (Array.isArray(jobs)) {
              console.log(`[Upwork Notifier] Axios captured ${jobs.length} job(s)`);
              window.postMessage({ __upworkNotifier: true, jobs }, '*');
            }
          }).catch(() => {});
        }
        return p;
      };
      console.log('[Upwork Notifier] Nuxt axios patched');
      return true;
    }
    function poll() { if (tryPatch() || attempts++ > 30) return; setTimeout(poll, 200); }
    setTimeout(poll, 300);
  })();
})();
