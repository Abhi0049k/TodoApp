const GITHUB_REPO = 'Abhi0049k/TodoApp';
const RELEASES_PAGE = `https://github.com/${GITHUB_REPO}/releases/latest`;
const WINDOWS_DIRECT_URL = `https://github.com/${GITHUB_REPO}/releases/latest/download/FocusFlow-Setup.exe`;
const ANDROID_APK_URL = `https://github.com/${GITHUB_REPO}/releases/latest/download/FocusFlow-Android.apk`;
const MACOS_DMG_URL = `https://github.com/${GITHUB_REPO}/releases/latest/download/FocusFlow-macOS.dmg`;

// Set this to your Google Play URL once your Play Store listing goes live:
// e.g. 'https://play.google.com/store/apps/details?id=io.github.abhi0049k.focusflow'
const PLAY_STORE_URL = '';

// Set this to your Microsoft Store URL once your Store listing goes live:
// e.g. 'https://apps.microsoft.com/detail/<your-store-id>'
const MS_STORE_URL = '';

// Flip to true once SignPath Foundation code signing is enabled in GitHub Secrets:
const WINDOWS_SIGNED = false;

function detectPlatform() {
  const ua = (navigator.userAgent || '').toLowerCase();
  if (ua.includes('android')) return 'android';
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'macos';
  return 'windows';
}

function formatBytes(bytes) {
  if (!bytes || typeof bytes !== 'number') return '';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

function setupDownloadCtas() {
  const platform = detectPlatform();
  const heroPrimary = document.getElementById('hero-primary-cta');
  const navCta = document.getElementById('nav-download-cta');
  const playBtn = document.getElementById('playstore-cta');
  const msBtn = document.getElementById('msstore-cta');
  const smartscreenNote = document.getElementById('smartscreen-note');

  const ctaByPlatform = {
    windows: {
      label: MS_STORE_URL ? 'Get from Microsoft Store' : 'Download for Windows (.exe)',
      href: MS_STORE_URL || WINDOWS_DIRECT_URL,
    },
    android: {
      label: PLAY_STORE_URL ? 'Get on Google Play' : 'Download Android (.apk)',
      href: PLAY_STORE_URL || ANDROID_APK_URL,
    },
    macos: {
      label: 'Download for macOS (.dmg)',
      href: MACOS_DMG_URL,
    },
  };

  const chosen = ctaByPlatform[platform] || ctaByPlatform.windows;
  if (heroPrimary) {
    heroPrimary.textContent = chosen.label;
    heroPrimary.setAttribute('href', chosen.href);
  }
  if (navCta) {
    navCta.setAttribute('href', '#download');
  }

  const cardToHighlight = document.getElementById(`card-${platform}`);
  if (cardToHighlight) {
    cardToHighlight.classList.add('is-featured');
  }

  if (playBtn) {
    if (PLAY_STORE_URL) {
      playBtn.setAttribute('href', PLAY_STORE_URL);
      playBtn.textContent = 'Get it on Google Play';
    } else {
      playBtn.setAttribute('href', '#android-play-note');
      playBtn.textContent = 'Google Play Store (Coming Soon)';
    }
  }

  if (msBtn) {
    if (MS_STORE_URL) {
      msBtn.setAttribute('href', MS_STORE_URL);
      msBtn.textContent = 'Get from Microsoft Store';
    } else {
      msBtn.setAttribute('href', '#download');
      msBtn.textContent = 'Microsoft Store (Coming Soon)';
    }
  }

  if (smartscreenNote && WINDOWS_SIGNED) {
    smartscreenNote.style.display = 'none';
  }
}

async function hydrateLatestReleaseMetadata() {
  const versionBadge = document.getElementById('release-version-badge');
  const winMeta = document.getElementById('win-asset-meta');
  const androidMeta = document.getElementById('android-asset-meta');
  const macMeta = document.getElementById('mac-asset-meta');

  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) {
      if (versionBadge) versionBadge.textContent = 'Release v1.0.0 · GitHub Releases';
      return;
    }
    const release = await res.json();
    const tag = release.tag_name || 'v1.0.0';
    if (versionBadge) {
      versionBadge.textContent = `Latest ${tag} · Windows, Android & macOS`;
    }

    const assets = Array.isArray(release.assets) ? release.assets : [];
    const findAsset = (suffix) =>
      assets.find((a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith(suffix));

    const winAsset = findAsset('.exe');
    const apkAsset = findAsset('.apk');
    const dmgAsset = findAsset('.dmg');

    if (winAsset && winMeta) {
      winMeta.textContent = `${tag} · ${formatBytes(winAsset.size)} · Windows 10/11 (64-bit)`;
      const winLink = document.getElementById('win-download-btn');
      if (winLink && winAsset.browser_download_url) {
        winLink.setAttribute('href', winAsset.browser_download_url);
      }
    }
    if (apkAsset && androidMeta) {
      androidMeta.textContent = `${tag} · ${formatBytes(apkAsset.size)} · Android 7.0+`;
      const apkLink = document.getElementById('android-apk-btn');
      if (apkLink && apkAsset.browser_download_url) {
        apkLink.setAttribute('href', apkAsset.browser_download_url);
      }
    }
    if (dmgAsset && macMeta) {
      macMeta.textContent = `${tag} · ${formatBytes(dmgAsset.size)} · Apple Silicon / macOS`;
      const macLink = document.getElementById('mac-download-btn');
      if (macLink && dmgAsset.browser_download_url) {
        macLink.setAttribute('href', dmgAsset.browser_download_url);
      }
    }
  } catch {
    if (versionBadge) {
      versionBadge.textContent = 'Open Source · Windows, Android & macOS';
    }
  }

  const fallbackLinks = document.querySelectorAll('[data-releases-fallback]');
  fallbackLinks.forEach((el) => {
    el.setAttribute('href', RELEASES_PAGE);
  });
}

function setupInteractivePreview() {
  const listEl = document.getElementById('preview-task-list');
  const dayLabelEl = document.getElementById('preview-day-label');
  const rolloverBtn = document.getElementById('simulate-rollover-btn');
  const clockEl = document.getElementById('preview-timer-clock');
  const toggleTimerBtn = document.getElementById('preview-timer-toggle');
  const resetTimerBtn = document.getElementById('preview-timer-reset');

  if (!listEl || !dayLabelEl || !rolloverBtn) return;

  let dayOffset = 0;
  let tasks = [
    {
      id: 't1',
      title: 'Send Q4 sprint summary before 5 PM',
      lifecycle: 'day_bound',
      done: false,
      expired: false,
      carryDays: 0,
      time: '10:30',
    },
    {
      id: 't2',
      title: 'Finalize Windows installer & release notes',
      lifecycle: 'carry_over',
      done: false,
      expired: false,
      carryDays: 1,
      time: '14:00',
    },
    {
      id: 't3',
      title: 'Deep work block + hydration check',
      lifecycle: 'recurring',
      done: true,
      expired: false,
      carryDays: 0,
      time: '09:00',
    },
  ];

  function renderTasks() {
    dayLabelEl.textContent =
      dayOffset === 0 ? 'Today · Active Workspace' : `Day +${dayOffset} · After Midnight Rollover`;
    listEl.innerHTML = '';

    tasks.forEach((task) => {
      const row = document.createElement('div');
      row.className = 'preview-task';
      if (task.done) row.classList.add('is-done');
      if (task.expired) row.classList.add('is-expired');

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'task-check';
      btn.setAttribute('aria-label', `Toggle ${task.title}`);
      btn.textContent = task.done ? '✓' : '';
      btn.addEventListener('click', () => {
        if (task.expired) return;
        task.done = !task.done;
        renderTasks();
      });

      const body = document.createElement('div');
      body.className = 'task-body';

      const title = document.createElement('div');
      title.className = 'task-title';
      title.textContent = task.title;

      const badges = document.createElement('div');
      badges.className = 'task-badges';

      const lifecycleBadge = document.createElement('span');
      if (task.lifecycle === 'day_bound') {
        lifecycleBadge.className = 'pill pill-amber';
        lifecycleBadge.textContent = task.expired ? 'Expired → Archive' : 'Today Only';
      } else if (task.lifecycle === 'carry_over') {
        lifecycleBadge.className = 'pill pill-sky';
        lifecycleBadge.textContent =
          task.carryDays > 0 ? `Carried ${task.carryDays}d` : 'Carry-Over';
      } else {
        lifecycleBadge.className = 'pill pill-emerald';
        lifecycleBadge.textContent = 'Daily Recurring';
      }

      const timeBadge = document.createElement('span');
      timeBadge.className = 'pill pill-muted mono';
      timeBadge.textContent = task.time;

      badges.appendChild(lifecycleBadge);
      badges.appendChild(timeBadge);
      body.appendChild(title);
      body.appendChild(badges);
      row.appendChild(btn);
      row.appendChild(body);
      listEl.appendChild(row);
    });
  }

  rolloverBtn.addEventListener('click', () => {
    if (dayOffset === 0) {
      dayOffset = 1;
      tasks = tasks.map((t) => {
        if (t.lifecycle === 'day_bound' && !t.done) {
          return { ...t, expired: true };
        }
        if (t.lifecycle === 'carry_over' && !t.done) {
          return { ...t, carryDays: t.carryDays + 1 };
        }
        if (t.lifecycle === 'recurring') {
          return { ...t, done: false };
        }
        return t;
      });
      rolloverBtn.textContent = 'Reset to Today';
    } else {
      dayOffset = 0;
      tasks = [
        {
          id: 't1',
          title: 'Send Q4 sprint summary before 5 PM',
          lifecycle: 'day_bound',
          done: false,
          expired: false,
          carryDays: 0,
          time: '10:30',
        },
        {
          id: 't2',
          title: 'Finalize Windows installer & release notes',
          lifecycle: 'carry_over',
          done: false,
          expired: false,
          carryDays: 1,
          time: '14:00',
        },
        {
          id: 't3',
          title: 'Deep work block + hydration check',
          lifecycle: 'recurring',
          done: true,
          expired: false,
          carryDays: 0,
          time: '09:00',
        },
      ];
      rolloverBtn.textContent = 'Simulate Midnight Rollover';
    }
    renderTasks();
  });

  renderTasks();

  if (clockEl && toggleTimerBtn && resetTimerBtn) {
    let remaining = 25 * 60;
    let running = false;
    let timerId = null;

    const renderClock = () => {
      const m = String(Math.floor(remaining / 60)).padStart(2, '0');
      const s = String(remaining % 60).padStart(2, '0');
      clockEl.textContent = `${m}:${s}`;
    };

    toggleTimerBtn.addEventListener('click', () => {
      if (running) {
        running = false;
        clearInterval(timerId);
        toggleTimerBtn.textContent = 'Start';
        toggleTimerBtn.classList.remove('is-active');
      } else {
        running = true;
        toggleTimerBtn.textContent = 'Pause';
        toggleTimerBtn.classList.add('is-active');
        timerId = setInterval(() => {
          remaining = remaining > 0 ? remaining - 1 : 25 * 60;
          renderClock();
        }, 1000);
      }
    });

    resetTimerBtn.addEventListener('click', () => {
      running = false;
      clearInterval(timerId);
      remaining = 25 * 60;
      toggleTimerBtn.textContent = 'Start';
      toggleTimerBtn.classList.remove('is-active');
      renderClock();
    });

    renderClock();
  }
}

document.addEventListener('DOMContentLoaded', () => {
  setupDownloadCtas();
  hydrateLatestReleaseMetadata();
  setupInteractivePreview();
});
