const API_BASE = '/api/my';

// ---- Element refs: Queue tab ----
const queueListEl = document.getElementById('queueList');
const historyListEl = document.getElementById('historyList');
const historyTitleEl = document.getElementById('historyTitle');
const emptyHintEl = document.getElementById('emptyHint');
const statusLineEl = document.getElementById('statusLine');
const pendingCountEl = document.getElementById('pendingCount');
const clearHistoryBtn = document.getElementById('clearHistoryBtn');
const nowPlayingWrap = document.getElementById('nowPlayingWrap');

// ---- Element refs: Setlist tab ----
const tabs = document.querySelectorAll('nav.tabs a');
const queueTab = document.getElementById('queueTab');
const setlistTab = document.getElementById('setlistTab');
const playlistUrlInput = document.getElementById('playlistUrlInput');
const importPlaylistBtn = document.getElementById('importPlaylistBtn');
const setlistSearchInput = document.getElementById('setlistSearchInput');
const setlistSearchResults = document.getElementById('setlistSearchResults');
const setlistSearchHint = document.getElementById('setlistSearchHint');
const setlistManageList = document.getElementById('setlistManageList');
const setlistManageHint = document.getElementById('setlistManageHint');
const setlistCountEl = document.getElementById('setlistCount');

// ---- Element refs: notifications ----
const notifyBtn = document.getElementById('notifyBtn');

// ---- Element refs: QR modal ----
const qrBtn = document.getElementById('qrBtn');
const qrModal = document.getElementById('qrModal');
const qrImg = document.getElementById('qrImg');
const guestLinkText = document.getElementById('guestLinkText');
const copyLinkBtn = document.getElementById('copyLinkBtn');
const closeQrBtn = document.getElementById('closeQrBtn');
const toast = document.getElementById('toast');

// ---- Element refs: Branding modal ----
const brandBtn = document.getElementById('brandBtn');
const brandModal = document.getElementById('brandModal');
const closeBrandBtn = document.getElementById('closeBrandBtn');
const saveBrandBtn = document.getElementById('saveBrandBtn');
const brandPhotoUrl = document.getElementById('brandPhotoUrl');
const brandBio = document.getElementById('brandBio');
const brandAccentColor = document.getElementById('brandAccentColor');
const brandAccentColorPicker = document.getElementById('brandAccentColorPicker');
const resetColorBtn = document.getElementById('resetColorBtn');
const brandInstagram = document.getElementById('brandInstagram');
const brandTiktok = document.getElementById('brandTiktok');
const brandWebsite = document.getElementById('brandWebsite');
const brandBooking = document.getElementById('brandBooking');
const brandTipVenmo = document.getElementById('brandTipVenmo');
const brandTipPaypal = document.getElementById('brandTipPaypal');
const brandTipZelle = document.getElementById('brandTipZelle');

const DEFAULT_ACCENT = '#ff5500';

// ---- Element refs: Events modal ----
const eventsBtn = document.getElementById('eventsBtn');
const currentEventBadge = document.getElementById('currentEventBadge');
const currentEventNameEl = document.getElementById('currentEventName');
const eventsModal = document.getElementById('eventsModal');
const closeEventsBtn = document.getElementById('closeEventsBtn');
const activeEventNameInput = document.getElementById('activeEventNameInput');
const activeEventMeta = document.getElementById('activeEventMeta');
const renameActiveEventBtn = document.getElementById('renameActiveEventBtn');
const newEventNameInput = document.getElementById('newEventNameInput');
const startNewEventBtn = document.getElementById('startNewEventBtn');
const pastEventsList = document.getElementById('pastEventsList');
const pastEventsHint = document.getElementById('pastEventsHint');
const eventHistoryView = document.getElementById('eventHistoryView');
const eventHistoryTitle = document.getElementById('eventHistoryTitle');
const eventHistoryList = document.getElementById('eventHistoryList');
const closeEventHistoryBtn = document.getElementById('closeEventHistoryBtn');

// ---- Element refs: Account modal ----
const accountBtn = document.getElementById('accountBtn');
const accountModal = document.getElementById('accountModal');
const closeAccountBtn = document.getElementById('closeAccountBtn');
const acctDjName = document.getElementById('acctDjName');
const acctEmail = document.getElementById('acctEmail');
const acctSlug = document.getElementById('acctSlug');
const acctPlan = document.getElementById('acctPlan');
const planTierList = document.getElementById('planTierList');
const logoutBtn = document.getElementById('logoutBtn');

// ---- Element refs: Analytics modal ----
const analyticsBtn = document.getElementById('analyticsBtn');
const analyticsModal = document.getElementById('analyticsModal');
const closeAnalyticsBtn = document.getElementById('closeAnalyticsBtn');
const analyticsUpsell = document.getElementById('analyticsUpsell');
const analyticsContent = document.getElementById('analyticsContent');
const analyticsUpgradeBtn = document.getElementById('analyticsUpgradeBtn');
const statTotalRequests = document.getElementById('statTotalRequests');
const statTotalPlayed = document.getElementById('statTotalPlayed');
const statTotalEvents = document.getElementById('statTotalEvents');
const analyticsTopSongs = document.getElementById('analyticsTopSongs');
const analyticsTopSongsHint = document.getElementById('analyticsTopSongsHint');
const analyticsEventBreakdown = document.getElementById('analyticsEventBreakdown');

const PLAN_TIERS = [
  { id: 'free', name: 'Free', price: '$0/mo', desc: 'Your page, live queue + voting, up to 15 setlist songs.' },
  { id: 'pro', name: 'Pro', price: '$10/mo', desc: 'Unlimited setlist songs, playlist import, and the analytics dashboard.' },
];

const POLL_MS = 3000;
let knownIds = new Set();
let firstLoad = true;
let me = null;

const VIBE_META = {
  hype: { emoji: '🔥', label: 'Hype', className: 'vibe-hype' },
  chill: { emoji: '🌙', label: 'Chill', className: 'vibe-chill' },
  throwback: { emoji: '🕺', label: 'Throwback', className: 'vibe-throwback' },
  dance: { emoji: '💃', label: 'Dance', className: 'vibe-dance' },
  anthem: { emoji: '✨', label: 'Anthem', className: 'vibe-anthem' },
};

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

let toastTimer = null;
function showToast(msg) {
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
}

// ---- Boot: confirm the session is valid before wiring anything up ----
async function boot() {
  try {
    const res = await fetch('/api/auth/me');
    if (!res.ok) {
      window.location.href = '/login';
      return;
    }
    me = await res.json();
    renderAccount();
    initApp();
  } catch {
    window.location.href = '/login';
  }
}

function planLabel(planId) {
  const tier = PLAN_TIERS.find((t) => t.id === planId);
  return tier ? tier.name : 'Free';
}

function renderAccount() {
  acctDjName.textContent = me.djName;
  acctEmail.textContent = me.email;
  acctSlug.textContent = `/dj/${me.slug}`;
  acctPlan.textContent = planLabel(me.plan);
  playlistUrlInput.placeholder = me.plan !== 'free'
    ? 'Paste a Spotify playlist link to import it…'
    : 'Paste a Spotify playlist link to import it… (Pro)';

  planTierList.innerHTML = '';
  PLAN_TIERS.forEach((tier) => {
    const row = document.createElement('div');
    row.className = 'plan-tier' + (tier.id === me.plan ? ' plan-tier-current' : '');
    row.innerHTML = `
      <div class="plan-tier-main">
        <div class="plan-tier-name">${tier.name} <span class="plan-tier-price">${tier.price}</span></div>
        <div class="plan-tier-desc">${tier.desc}</div>
      </div>
      ${tier.id === me.plan
        ? `<span class="plan-tier-badge">Current plan</span>`
        : `<button class="btn-secondary" data-plan="${tier.id}">Switch</button>`}
    `;
    if (tier.id !== me.plan) {
      row.querySelector('button').addEventListener('click', (e) => switchPlan(tier.id, e.target));
    }
    planTierList.appendChild(row);
  });
}

async function switchPlan(planId, btn) {
  const originalText = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Switching…';
  }
  try {
    const res = await fetch('/api/account/plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan: planId }),
    });
    if (!res.ok) throw new Error();
    me = await res.json();
    renderAccount();
    showToast(planId === 'free' ? 'Switched to Free plan.' : `Welcome to ${planLabel(planId)}! 🎉`);
    return true;
  } catch {
    showToast('Could not update plan — try again.');
    return false;
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  }
}

function renderBrandingForm() {
  brandPhotoUrl.value = me.photoUrl || '';
  brandBio.value = me.bio || '';
  const accent = me.accentColor || DEFAULT_ACCENT;
  brandAccentColor.value = me.accentColor || '';
  brandAccentColorPicker.value = accent;
  brandInstagram.value = me.instagramUrl || '';
  brandTiktok.value = me.tiktokUrl || '';
  brandWebsite.value = me.websiteUrl || '';
  brandBooking.value = me.bookingUrl || '';
  brandTipVenmo.value = me.tipVenmo || '';
  brandTipPaypal.value = me.tipPaypal || '';
  brandTipZelle.value = me.tipZelle || '';
}

// ---- Account modal ----
accountBtn.addEventListener('click', () => {
  accountModal.style.display = 'flex';
});
closeAccountBtn.addEventListener('click', () => {
  accountModal.style.display = 'none';
});
accountModal.addEventListener('click', (e) => {
  if (e.target === accountModal) accountModal.style.display = 'none';
});

logoutBtn.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.href = '/login';
});

// ---- Branding modal ----
brandBtn.addEventListener('click', () => {
  renderBrandingForm();
  brandModal.style.display = 'flex';
});
closeBrandBtn.addEventListener('click', () => {
  brandModal.style.display = 'none';
});
brandModal.addEventListener('click', (e) => {
  if (e.target === brandModal) brandModal.style.display = 'none';
});

// Keep the color picker and hex text field in sync with each other.
brandAccentColorPicker.addEventListener('input', () => {
  brandAccentColor.value = brandAccentColorPicker.value;
});
brandAccentColor.addEventListener('input', () => {
  const v = brandAccentColor.value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(v)) brandAccentColorPicker.value = v;
});
resetColorBtn.addEventListener('click', () => {
  brandAccentColor.value = '';
  brandAccentColorPicker.value = DEFAULT_ACCENT;
});

saveBrandBtn.addEventListener('click', async () => {
  const accentColorRaw = brandAccentColor.value.trim();
  if (accentColorRaw && !/^#[0-9a-fA-F]{6}$/.test(accentColorRaw)) {
    showToast('Accent color must be a hex code like #ff5500.');
    return;
  }
  saveBrandBtn.disabled = true;
  saveBrandBtn.textContent = 'Saving…';
  try {
    const res = await fetch(`${API_BASE}/branding`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        photoUrl: brandPhotoUrl.value.trim(),
        bio: brandBio.value.trim(),
        accentColor: accentColorRaw,
        instagramUrl: brandInstagram.value.trim(),
        tiktokUrl: brandTiktok.value.trim(),
        websiteUrl: brandWebsite.value.trim(),
        bookingUrl: brandBooking.value.trim(),
        tipVenmo: brandTipVenmo.value.trim(),
        tipPaypal: brandTipPaypal.value.trim(),
        tipZelle: brandTipZelle.value.trim(),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Could not save your page.');
      return;
    }
    me = data;
    renderBrandingForm();
    showToast('Page updated ✓');
    brandModal.style.display = 'none';
  } catch {
    showToast('Could not save — check your connection and try again.');
  } finally {
    saveBrandBtn.disabled = false;
    saveBrandBtn.textContent = 'Save changes';
  }
});

// ---- Desktop notifications for new requests ----
const NOTIFY_SUPPORTED = 'Notification' in window;

function updateNotifyBtn() {
  if (!NOTIFY_SUPPORTED) {
    notifyBtn.style.display = 'none';
    return;
  }
  if (Notification.permission === 'granted') {
    notifyBtn.classList.add('active');
    notifyBtn.classList.remove('muted');
    notifyBtn.title = 'Desktop alerts are on for new requests';
  } else if (Notification.permission === 'denied') {
    notifyBtn.classList.remove('active');
    notifyBtn.classList.add('muted');
    notifyBtn.title = 'Desktop alerts are blocked — enable notifications for this site in your browser settings';
  } else {
    notifyBtn.classList.remove('active', 'muted');
    notifyBtn.title = 'Click to enable desktop alerts for new requests';
  }
}

function requestNotificationPermission() {
  if (!NOTIFY_SUPPORTED || Notification.permission !== 'default') {
    updateNotifyBtn();
    return;
  }
  Notification.requestPermission().then((perm) => {
    updateNotifyBtn();
    if (perm === 'granted') showToast('Desktop alerts enabled 🔔');
  });
}

notifyBtn.addEventListener('click', requestNotificationPermission);
updateNotifyBtn();
// Try once on load too — most browsers allow this without a click, and if they
// don't, the bell button above is the fallback (a real user gesture).
requestNotificationPermission();

function sendRequestNotifications(newOnes) {
  if (!NOTIFY_SUPPORTED || Notification.permission !== 'granted' || !newOnes.length) return;
  let n;
  if (newOnes.length === 1) {
    const item = newOnes[0];
    const who = item.requestedBy && item.requestedBy !== 'Anonymous' ? ` · requested by ${item.requestedBy}` : '';
    n = new Notification('🎧 New song request', {
      body: `${item.title} — ${item.artist}${who}`,
      icon: item.artworkUrl || undefined,
      tag: `wavcue-request-${item.id}`,
    });
  } else {
    n = new Notification('🎧 New song requests', {
      body: `${newOnes.length} new requests just came in`,
      tag: 'wavcue-request-batch',
    });
  }
  n.onclick = () => {
    window.focus();
    n.close();
  };
}

function initApp() {
  // ---- Tabs ----
  tabs.forEach((tab) => {
    tab.addEventListener('click', (e) => {
      e.preventDefault();
      tabs.forEach((t) => t.classList.toggle('active', t === tab));
      queueTab.style.display = tab.dataset.tab === 'queue' ? 'block' : 'none';
      setlistTab.style.display = tab.dataset.tab === 'setlist' ? 'block' : 'none';
      if (tab.dataset.tab === 'setlist') loadSetlistManage();
    });
  });

  // ---- QR / guest link modal ----
  qrBtn.addEventListener('click', () => {
    const guestUrl = `${window.location.origin}/dj/${me.slug}`;
    guestLinkText.textContent = guestUrl;
    qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=8&data=${encodeURIComponent(guestUrl)}`;
    qrModal.style.display = 'flex';
  });

  closeQrBtn.addEventListener('click', () => {
    qrModal.style.display = 'none';
  });

  qrModal.addEventListener('click', (e) => {
    if (e.target === qrModal) qrModal.style.display = 'none';
  });

  copyLinkBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(guestLinkText.textContent);
      showToast('Link copied! 📋');
    } catch {
      showToast('Could not copy — copy it manually.');
    }
  });

  // ---- Now Playing panel ----
  async function loadNowPlaying() {
    try {
      const res = await fetch(`${API_BASE}/now-playing`);
      const np = await res.json();
      if (!np) {
        nowPlayingWrap.innerHTML = `<div class="now-playing-empty">🔇 Nothing on the deck — hit ✓ on a request to start playing it.</div>`;
        return;
      }
      nowPlayingWrap.innerHTML = `
        <div class="now-playing">
          <div class="vinyl"></div>
          <div class="np-meta">
            <div class="np-label"><span class="dot"></span> Now Playing</div>
            <div class="np-title">${escapeHtml(np.title)}</div>
            <div class="np-artist">${escapeHtml(np.artist)} · requested by ${escapeHtml(np.requestedBy)}</div>
          </div>
          <div class="hype-btn" style="pointer-events:none;">
            🔥
            <span class="hype-count">${np.hypeCount} hype</span>
          </div>
        </div>
      `;
    } catch {
      // Silent fail on background poll.
    }
  }

  loadNowPlaying();
  setInterval(loadNowPlaying, 5000);

  // ---- Events ----
  function fmtDate(ts) {
    if (!ts) return '';
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function renderEventHistoryList(items) {
    eventHistoryList.innerHTML = '';
    if (!items.length) {
      eventHistoryList.innerHTML = `<div class="empty-hint" style="display:block;">No requests during this event.</div>`;
      return;
    }
    items.forEach((item) => {
      const div = document.createElement('div');
      div.className = 'request-card';
      div.innerHTML = `
        <img src="${escapeHtml(item.artworkUrl || '')}" alt="" onerror="this.style.visibility='hidden'" />
        <div class="meta">
          <div class="title">${escapeHtml(item.title)}</div>
          <div class="artist">${escapeHtml(item.artist)}</div>
          <div class="who">${escapeHtml(item.requestedBy)} · ${item.status === 'played' ? 'played' : item.status === 'rejected' ? 'skipped' : 'pending'}</div>
        </div>
      `;
      eventHistoryList.appendChild(div);
    });
  }

  async function viewEventHistory(event) {
    eventHistoryTitle.textContent = `History · ${event.name}`;
    eventHistoryView.style.display = 'block';
    eventHistoryList.innerHTML = `<div class="empty-hint" style="display:block;">Loading…</div>`;
    try {
      const res = await fetch(`${API_BASE}/queue?eventId=${encodeURIComponent(event.id)}`);
      const items = await res.json();
      renderEventHistoryList(items);
    } catch {
      eventHistoryList.innerHTML = `<div class="empty-hint" style="display:block;">Could not load history.</div>`;
    }
  }

  closeEventHistoryBtn.addEventListener('click', () => {
    eventHistoryView.style.display = 'none';
  });

  let activeEventId = null;

  function renderEvents(events) {
    const active = events.find((e) => e.active);
    const past = events.filter((e) => !e.active);

    if (active) {
      activeEventId = active.id;
      activeEventNameInput.value = active.name;
      activeEventMeta.textContent = `Started ${fmtDate(active.createdAt)} · ${active.requestCount} request${active.requestCount === 1 ? '' : 's'}`;
      currentEventNameEl.textContent = active.name;
    }

    pastEventsList.innerHTML = '';
    if (!past.length) {
      pastEventsHint.style.display = 'block';
    } else {
      pastEventsHint.style.display = 'none';
      past.forEach((event) => {
        const row = document.createElement('div');
        row.className = 'event-row';
        row.innerHTML = `
          <div class="event-row-main">
            <strong>${escapeHtml(event.name)}</strong>
            <span class="event-row-meta">${fmtDate(event.archivedAt || event.createdAt)} · ${event.requestCount} request${event.requestCount === 1 ? '' : 's'}</span>
          </div>
          <div class="event-actions">
            <button class="btn-secondary" data-action="view">View</button>
            <button class="btn-secondary" data-action="switch">Switch to this</button>
          </div>
        `;
        row.querySelector('[data-action="view"]').addEventListener('click', () => viewEventHistory(event));
        row.querySelector('[data-action="switch"]').addEventListener('click', async () => {
          if (!confirm(`Switch back to "${event.name}"? This will archive the currently live event and clear Now Playing.`)) return;
          const res = await fetch(`${API_BASE}/events/${event.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ active: true }),
          });
          if (!res.ok) {
            showToast('Could not switch events.');
            return;
          }
          eventHistoryView.style.display = 'none';
          showToast(`Now live: ${event.name} 🎛️`);
          await loadEvents();
          await refresh();
          await loadNowPlaying();
        });
        pastEventsList.appendChild(row);
      });
    }
  }

  async function loadEvents() {
    try {
      const res = await fetch(`${API_BASE}/events`);
      const events = await res.json();
      renderEvents(events);
    } catch {
      // Silent fail — the modal just won't populate.
    }
  }

  eventsBtn.addEventListener('click', () => {
    eventHistoryView.style.display = 'none';
    eventsModal.style.display = 'flex';
    loadEvents();
  });
  currentEventBadge.addEventListener('click', () => {
    eventHistoryView.style.display = 'none';
    eventsModal.style.display = 'flex';
    loadEvents();
  });
  closeEventsBtn.addEventListener('click', () => {
    eventsModal.style.display = 'none';
  });
  eventsModal.addEventListener('click', (e) => {
    if (e.target === eventsModal) eventsModal.style.display = 'none';
  });

  renameActiveEventBtn.addEventListener('click', async () => {
    const name = activeEventNameInput.value.trim();
    if (!name || !activeEventId) {
      showToast('Give the event a name.');
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/events/${activeEventId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not rename the event.');
        return;
      }
      currentEventNameEl.textContent = data.name;
      showToast('Event renamed ✓');
    } catch {
      showToast('Could not rename — try again.');
    }
  });

  startNewEventBtn.addEventListener('click', async () => {
    const name = newEventNameInput.value.trim();
    if (!name) {
      showToast('Name the new event first.');
      return;
    }
    if (!confirm(`Start "${name}"? This archives the current event (its history is kept) and gives you a fresh live queue.`)) return;
    startNewEventBtn.disabled = true;
    try {
      const res = await fetch(`${API_BASE}/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not start the event.');
        return;
      }
      newEventNameInput.value = '';
      showToast(`Now live: ${data.name} 🎉`);
      await loadEvents();
      await refresh();
      await loadNowPlaying();
    } catch {
      showToast('Could not start the event — try again.');
    } finally {
      startNewEventBtn.disabled = false;
    }
  });

  loadEvents();

  // ---- Analytics (Pro plan) ----
  function renderAnalytics(data) {
    statTotalRequests.textContent = data.totalRequests;
    statTotalPlayed.textContent = data.totalPlayed;
    statTotalEvents.textContent = data.totalEvents;

    analyticsTopSongs.innerHTML = '';
    if (!data.topSongs.length) {
      analyticsTopSongsHint.style.display = 'block';
    } else {
      analyticsTopSongsHint.style.display = 'none';
      data.topSongs.forEach((song, idx) => {
        const div = document.createElement('div');
        div.className = 'request-card';
        div.innerHTML = `
          <div class="queue-pos">#${idx + 1}</div>
          <img src="${escapeHtml(song.artworkUrl || '')}" alt="" onerror="this.style.visibility='hidden'" />
          <div class="meta">
            <div class="title">${escapeHtml(song.title)}</div>
            <div class="artist">${escapeHtml(song.artist)}</div>
            <div class="who">Requested ${song.timesRequested}× · ${song.totalVotes} total votes</div>
          </div>
        `;
        analyticsTopSongs.appendChild(div);
      });
    }

    analyticsEventBreakdown.innerHTML = '';
    data.eventBreakdown.forEach((event) => {
      const row = document.createElement('div');
      row.className = 'event-row';
      row.innerHTML = `
        <div class="event-row-main">
          <strong>${escapeHtml(event.name)}</strong>
          <span class="event-row-meta">${fmtDate(event.archivedAt || event.createdAt)}</span>
        </div>
        <span class="count-pill">${event.requestCount} request${event.requestCount === 1 ? '' : 's'}</span>
      `;
      analyticsEventBreakdown.appendChild(row);
    });
  }

  async function loadAnalytics() {
    if (me.plan !== 'pro') {
      analyticsUpsell.style.display = 'block';
      analyticsContent.style.display = 'none';
      return;
    }
    analyticsUpsell.style.display = 'none';
    analyticsContent.style.display = 'block';
    try {
      const res = await fetch(`${API_BASE}/analytics`);
      if (!res.ok) return;
      renderAnalytics(await res.json());
    } catch {
      // Silent fail — modal just won't populate.
    }
  }

  analyticsBtn.addEventListener('click', () => {
    analyticsModal.style.display = 'flex';
    loadAnalytics();
  });
  closeAnalyticsBtn.addEventListener('click', () => {
    analyticsModal.style.display = 'none';
  });
  analyticsModal.addEventListener('click', (e) => {
    if (e.target === analyticsModal) analyticsModal.style.display = 'none';
  });
  analyticsUpgradeBtn.addEventListener('click', async () => {
    const ok = await switchPlan('pro', analyticsUpgradeBtn);
    if (ok) await loadAnalytics();
  });

  // ---- Beep on new request ----
  let audioCtx = null;
  let audioUnlocked = false;
  document.addEventListener('click', () => {
    if (!audioUnlocked) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      audioUnlocked = true;
    }
  }, { once: true });

  function playBeep() {
    if (!audioUnlocked || !audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.4);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.4);
  }

  function timeAgo(ts) {
    const secs = Math.floor((Date.now() - ts) / 1000);
    if (secs < 60) return 'just now';
    const mins = Math.floor(secs / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ago`;
  }

  // ---- Queue tab ----
  function renderCard(item, isHistory, position, maxVotes) {
    const div = document.createElement('div');
    div.className = 'request-card'
      + (!isHistory && position === 1 ? ' top-request' : '')
      + (!isHistory && !knownIds.has(item.id) && !firstLoad ? ' new' : '');

    const actions = isHistory
      ? `<button class="icon-btn play" title="Back to queue" data-action="pending">↺</button>
         <button class="icon-btn skip" title="Delete" data-action="delete">✕</button>`
      : `<button class="icon-btn play" title="Now playing" data-action="played">▶</button>
         <button class="icon-btn skip" title="Skip" data-action="rejected">✕</button>`;

    const vuBar = !isHistory
      ? `<div class="vu-meter">
           <div class="vu-track"><div class="vu-fill" style="width:${Math.round((item.votes / maxVotes) * 100)}%"></div></div>
           <span class="vu-count">${item.votes} votes</span>
         </div>`
      : '';

    div.innerHTML = `
      ${!isHistory ? `<div class="queue-pos">#${position}</div>` : ''}
      <img src="${escapeHtml(item.artworkUrl || '')}" alt="" onerror="this.style.visibility='hidden'" />
      <div class="meta">
        <div class="title">${escapeHtml(item.title)}</div>
        <div class="artist">${escapeHtml(item.artist)}</div>
        <div class="who">${escapeHtml(item.requestedBy)} · ${timeAgo(item.createdAt)}${item.status === 'rejected' ? ' · skipped' : ''}</div>
        ${item.note ? `<div class="note">"${escapeHtml(item.note)}"</div>` : ''}
        ${vuBar}
      </div>
      <div class="actions">${actions}</div>
    `;

    div.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => handleAction(item.id, btn.dataset.action));
    });

    return div;
  }

  async function handleAction(id, action) {
    if (action === 'delete') {
      await fetch(`${API_BASE}/queue/${id}`, { method: 'DELETE' });
    } else {
      await fetch(`${API_BASE}/queue/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: action }),
      });
    }
    await refresh();
    if (action === 'played') await loadNowPlaying();
  }

  clearHistoryBtn.addEventListener('click', async () => {
    await fetch(`${API_BASE}/queue/clear-history`, { method: 'POST' });
    await refresh();
  });

  async function refresh() {
    try {
      const res = await fetch(`${API_BASE}/queue`);
      const items = await res.json();

      const pending = items.filter((i) => i.status === 'pending');
      const history = items.filter((i) => i.status !== 'pending');
      const maxVotes = Math.max(...pending.map((i) => i.votes), 1);

      const newOnes = pending.filter((i) => !knownIds.has(i.id));
      if (!firstLoad && newOnes.length) {
        playBeep();
        sendRequestNotifications(newOnes);
      }

      queueListEl.innerHTML = '';
      if (!pending.length) {
        emptyHintEl.style.display = 'block';
      } else {
        emptyHintEl.style.display = 'none';
        pending.forEach((item, idx) => queueListEl.appendChild(renderCard(item, false, idx + 1, maxVotes)));
      }

      historyListEl.innerHTML = '';
      if (history.length) {
        historyTitleEl.style.display = 'block';
        history.forEach((item) => historyListEl.appendChild(renderCard(item, true)));
      } else {
        historyTitleEl.style.display = 'none';
      }

      knownIds = new Set(items.map((i) => i.id));
      pendingCountEl.textContent = pending.length;
      statusLineEl.textContent = `Live · updates every ${POLL_MS / 1000}s`;
      firstLoad = false;
    } catch {
      statusLineEl.textContent = 'Connection lost — retrying…';
    }
  }

  refresh();
  setInterval(refresh, POLL_MS);

  // ---- Setlist tab: playlist import ----
  async function importPlaylist() {
    const url = playlistUrlInput.value.trim();
    if (!url) return;
    importPlaylistBtn.disabled = true;
    importPlaylistBtn.textContent = 'Importing…';
    try {
      const res = await fetch(`${API_BASE}/setlist/import-playlist`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not import that playlist.');
        return;
      }
      if (data.added === 0 && data.skipped === 0) {
        showToast('No tracks found in that playlist.');
      } else {
        const parts = [`Imported ${data.added} song${data.added === 1 ? '' : 's'}`];
        if (data.skipped) parts.push(`${data.skipped} already in setlist`);
        if (data.capped) parts.push(`stopped at 500 tracks`);
        showToast(`${parts.join(' · ')} 🎶`);
      }
      playlistUrlInput.value = '';
      await loadSetlistManage();
    } catch {
      showToast('Import failed — check your connection and try again.');
    } finally {
      importPlaylistBtn.disabled = false;
      importPlaylistBtn.textContent = 'Import';
    }
  }

  importPlaylistBtn.addEventListener('click', importPlaylist);
  playlistUrlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') importPlaylist();
  });

  // ---- Setlist tab: single-song search ----
  let setlistDebounce = null;
  let setlistQueryId = 0;

  setlistSearchInput.addEventListener('input', () => {
    clearTimeout(setlistDebounce);
    const q = setlistSearchInput.value.trim();
    setlistDebounce = setTimeout(() => runSetlistSearch(q), 350);
  });

  async function runSetlistSearch(query) {
    const queryId = ++setlistQueryId;
    if (!query) {
      setlistSearchResults.innerHTML = '';
      setlistSearchHint.textContent = 'Search for songs to add them to the setlist guests can pick from.';
      setlistSearchHint.style.display = 'block';
      return;
    }
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
      const data = await res.json();
      if (queryId !== setlistQueryId) return;
      setlistSearchResults.innerHTML = '';
      if (!Array.isArray(data) || !data.length) {
        setlistSearchHint.textContent = 'No songs found.';
        setlistSearchHint.style.display = 'block';
        return;
      }
      setlistSearchHint.style.display = 'none';
      data.forEach((t) => {
        const div = document.createElement('div');
        div.className = 'track';
        div.innerHTML = `
          <img src="${escapeHtml(t.artworkUrl || '')}" alt="" onerror="this.style.visibility='hidden'" />
          <div class="meta">
            <div class="title">${escapeHtml(t.title)}</div>
            <div class="artist">${escapeHtml(t.artist)}</div>
          </div>
          <button class="icon-btn play" title="Add to setlist">+</button>
        `;
        div.querySelector('button').addEventListener('click', async (e) => {
          e.stopPropagation();
          const res2 = await fetch(`${API_BASE}/setlist`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              trackId: t.trackId,
              title: t.title,
              artist: t.artist,
              artworkUrl: t.artworkUrl,
            }),
          });
          const data2 = await res2.json();
          if (!res2.ok) {
            showToast(data2.error || 'Could not add song.');
            return;
          }
          showToast('Added to setlist ✓');
          await loadSetlistManage();
        });
        setlistSearchResults.appendChild(div);
      });
    } catch {
      setlistSearchHint.textContent = 'Search failed. Try again.';
      setlistSearchHint.style.display = 'block';
    }
  }

  async function loadSetlistManage() {
    try {
      const res = await fetch(`${API_BASE}/setlist`);
      const data = await res.json();
      setlistCountEl.textContent = data.length;
      setlistManageList.innerHTML = '';
      if (!data.length) {
        setlistManageHint.style.display = 'block';
        return;
      }
      setlistManageHint.style.display = 'none';
      data.forEach((item) => {
        const div = document.createElement('div');
        div.className = 'request-card';

        const vibeChips = Object.entries(VIBE_META)
          .map(([key, meta]) => {
            const active = item.vibe === key ? 'active' : '';
            return `<button class="chip ${active}" data-vibe="${key}" style="padding:4px 9px;font-size:0.72rem;">${meta.emoji}</button>`;
          })
          .join('');

        div.innerHTML = `
          <img src="${escapeHtml(item.artworkUrl || '')}" alt="" onerror="this.style.visibility='hidden'" />
          <div class="meta">
            <div class="title">${escapeHtml(item.title)}</div>
            <div class="artist">${escapeHtml(item.artist)}</div>
            <div class="chip-row" style="margin-top:6px;margin-bottom:0;">${vibeChips}</div>
          </div>
          <div class="actions">
            <button class="icon-btn skip" title="Remove from setlist">✕</button>
          </div>
        `;
        div.querySelector('.icon-btn.skip').addEventListener('click', async () => {
          await fetch(`${API_BASE}/setlist/${item.id}`, { method: 'DELETE' });
          await loadSetlistManage();
        });
        div.querySelectorAll('.chip').forEach((chip) => {
          chip.addEventListener('click', async () => {
            const newVibe = item.vibe === chip.dataset.vibe ? null : chip.dataset.vibe;
            await fetch(`${API_BASE}/setlist/${item.id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ vibe: newVibe }),
            });
            await loadSetlistManage();
          });
        });
        setlistManageList.appendChild(div);
      });
    } catch {
      setlistManageHint.textContent = 'Could not load the setlist.';
      setlistManageHint.style.display = 'block';
    }
  }
}

boot();
