# Upwork Job Notifier (Firefox)

A Firefox add-on that polls your Upwork "Most Recent" feed every 5–10 minutes and alerts you to new job postings via browser notifications and optional email.

**Requires Firefox 128 or newer.**

## Features

- **Automatic polling** — checks for new jobs every 5–10 minutes (randomized to reduce fingerprinting)
- **Browser notifications** — desktop notification with job titles as soon as new matches are found
- **Email alerts** — sends a formatted email digest via EmailJS (free tier: 200 emails/month)
- **Keyword filters** — include or exclude jobs by keywords in the title/description
- **Budget filters** — filter by job type (hourly/fixed), hourly rate range, and minimum client total spent
- **Popup dashboard** — see the last 5 matching jobs and trigger an immediate check

## Installation

### Temporary (development)

1. Clone or download this repository.
2. Open Firefox and go to `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select the `manifest.json` file inside the project folder.
4. The extension icon appears in your toolbar. Click it and then **Settings** to configure.

> Temporary add-ons are removed when Firefox restarts. For a persistent install, sign the add-on through [addons.mozilla.org](https://addons.mozilla.org/developers/) or use Firefox Developer Edition / Nightly with `xpinstall.signatures.required` set to `false` in `about:config`.

## Email Setup (optional)

Email notifications use [EmailJS](https://www.emailjs.com/) — no server required, credentials stay in your browser.

1. Sign up free at [emailjs.com](https://www.emailjs.com/).
2. **Email Services → Add New Service → Gmail** → connect your account → copy the **Service ID**.
3. **Email Templates → Create New Template**. Set the fields:
   - *To Email* → `{{to_email}}`
   - *Subject* → `{{subject}}`
   - *Body* → `{{message}}`

   Save the template and copy the **Template ID**.
4. **Account → General** → copy your **Public Key**.
5. Paste all three values plus your recipient email into the extension's Settings page and click **Save**.
6. Click **Test** to verify a sample email arrives.

## Filters

Open **Settings** (click the extension icon → Settings link at the bottom).

| Filter | Description |
|---|---|
| Include keywords | Only notify about jobs containing at least one term. Comma-separated. |
| Exclude keywords | Never notify about jobs containing any of these terms. Comma-separated. |
| Job Type | All, Hourly only, or Fixed Price only. |
| Hourly Rate Range | Min and/or max hourly rate. Jobs without a rate listed are always included. |
| Min Client Spent | Skip clients who have spent less than this amount total on Upwork. |

## How It Works

1. On install (and after each check), the service worker schedules an alarm 5–10 minutes out.
2. When the alarm fires, the background script looks for an open tab at `upwork.com/nx/find-work/most-recent` or `saved-jobs` (including the `/nx/s/find-work/` variant some accounts use). If one exists it sends a message to the content script to scrape the feed; otherwise it opens the tab silently in the background.
3. The content script intercepts Upwork's internal GraphQL feed response and forwards the job list to the background.
4. The background filters jobs to only those posted since the last check, applies your keyword/budget filters, and fires a browser notification + email if any pass.
5. The popup badge shows the count of matching jobs from the most recent check.

## Files

| File | Purpose |
|---|---|
| `manifest.json` | Extension manifest (MV3) |
| `background.js` | Service worker — alarm scheduling, filtering, notifications, email |
| `content-main.js` | MAIN-world script — intercepts Upwork's fetch responses |
| `content.js` | ISOLATED-world script — bridges data to the background |
| `popup.js / popup.html` | Toolbar popup UI |
| `options.js / options.html` | Settings page |

## Permissions

| Permission | Reason |
|---|---|
| `alarms` | Schedule periodic checks |
| `notifications` | Show desktop notifications |
| `storage` | Persist settings and last-check timestamp |
| `tabs` | Open/reload the Upwork feed tab |
| `scripting` | Inject content scripts on demand |
| `https://www.upwork.com/*` | Read the job feed |
| `https://api.emailjs.com/*` | Send email notifications |

## Privacy

All data (filters, EmailJS credentials, last-check time) is stored locally in Firefox's `storage.sync` / `storage.local`. Nothing is sent to any server except the EmailJS API when you have email configured.
