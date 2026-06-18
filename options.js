async function load() {
  const { filters = {}, emailConfig = {} } = await chrome.storage.sync.get(['filters', 'emailConfig']);

  document.getElementById('include').value = filters.include || '';
  document.getElementById('exclude').value = filters.exclude || '';

  const jobType = filters.jobType || 'both';
  const radio = document.querySelector(`input[name="jobType"][value="${jobType}"]`);
  if (radio) radio.checked = true;
  updateRateVisibility(jobType);

  document.getElementById('minRate').value = filters.minRate || '';
  document.getElementById('maxRate').value = filters.maxRate || '';
  document.getElementById('minClientSpent').value = filters.minClientSpent || '';

  document.getElementById('serviceId').value = emailConfig.serviceId || '';
  document.getElementById('templateId').value = emailConfig.templateId || '';
  document.getElementById('publicKey').value = emailConfig.publicKey || '';
  document.getElementById('recipientEmail').value = emailConfig.recipientEmail || '';
}

function updateRateVisibility(jobType) {
  document.getElementById('rateFields').style.display = jobType === 'fixed' ? 'none' : 'block';
}

document.querySelectorAll('input[name="jobType"]').forEach(r => {
  r.addEventListener('change', () => updateRateVisibility(r.value));
});

document.getElementById('saveEmail').addEventListener('click', async () => {
  await chrome.storage.sync.set({
    emailConfig: {
      serviceId: document.getElementById('serviceId').value.trim(),
      templateId: document.getElementById('templateId').value.trim(),
      publicKey: document.getElementById('publicKey').value.trim(),
      recipientEmail: document.getElementById('recipientEmail').value.trim()
    }
  });
  flash('savedEmail', 'Saved!');
});

document.getElementById('testEmail').addEventListener('click', async () => {
  const btn = document.getElementById('testEmail');
  btn.disabled = true;
  btn.textContent = 'Sending...';
  try {
    const resp = await chrome.runtime.sendMessage({ action: 'testEmail' });
    flash('savedEmail', resp?.ok ? 'Sent!' : (resp?.error || 'Failed'));
  } catch (e) {
    flash('savedEmail', 'Error');
  }
  btn.disabled = false;
  btn.textContent = 'Test';
});


document.getElementById('saveFilters').addEventListener('click', async () => {
  const jobType = document.querySelector('input[name="jobType"]:checked')?.value || 'both';
  await chrome.storage.sync.set({
    filters: {
      include: document.getElementById('include').value.trim(),
      exclude: document.getElementById('exclude').value.trim(),
      jobType,
      minRate: document.getElementById('minRate').value.trim(),
      maxRate: document.getElementById('maxRate').value.trim(),
      minClientSpent: document.getElementById('minClientSpent').value.trim()
    }
  });
  flash('savedFilters', 'Saved!');
});

document.getElementById('clearHistory').addEventListener('click', async () => {
  await chrome.storage.local.remove(['lastCheck', 'lastNewCount', 'recentJobs']);
  alert('History cleared.');
});

function flash(id, text = 'Saved!') {
  const el = document.getElementById(id);
  el.textContent = text;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2500);
}

load();
