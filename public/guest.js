// ---- Resolve DJ slug from the URL: /dj/<slug> ----
const pathParts = window.location.pathname.split('/').filter(Boolean);
const SLUG = pathParts[0] === 'dj' ? decodeURIComponent(pathParts[1] || '') : '';
const API_BASE = `/api/dj/${encodeURIComponent(SLUG)}`;

const notFoundView = document.getElementById('notFoundView');
const guestApp = document.getElementById('guestApp');
const pageTitle = document.getElementById('pageTitle');
const pageSub = document.getElementById('pageSub');
const djPhoto = document.getElementById('djPhoto');
const djBio = document.getElementById('djBio');
const djLinks = document.getElementById('djLinks');

// ---- Element refs ----
const tabs = document.querySelectorAll('nav.tabs a');
const searchView = document.getElementById('searchView');
const setlistView = document.getElementById('setlistView');
const queueView = document.getElementById('queueView');
const selectedView = document.getElementById('selectedView');

const searchInput = document.getElementById('searchInput');
const resultsEl = document.getElementById('results');
const emptyHint = document.getElementById('emptyHint');

const vibeFilterRow = document.getElementById('vibeFilterRow');
const setlistResultsEl = document.getElementById('setlistResults');
const setlistEmptyHint = document.getElementById('setlistEmptyHint');

const liveQueueListEl = document.getElementById('liveQueueList');
const queueEmptyHint = document.getElementById('queueEmptyHint');

const nowPlayingWrap = document.getElementById('nowPlayingWrap');

const selectedTrackEl = document.getElementById('selectedTrack');
const nameInput = document.getElementById('nameInput');
const noteInput = document.getElementById('noteInput');
const sendBtn = document.getElementById('sendBtn');
const backBtn = document.getElementById('backBtn');
const toast = document.getElementById('toast');

let selectedTrack = null;
let debounceTimer = null;
let lastQueryId = 0;
let rememberedName = '';
let queuePollTimer = null;
let fullSetlist = [];
let activeVibeFilter = 'all';

const VIBE_META = {
  hype: { emoji: '🔥', label: 'Hype', className: 'vibe-hype' },
  chill: { emoji: '🌙', label: 'Chill', className: 'vibe-chill' },
  throwback: { emoji: '🕺', label: 'Throwback', className: 'vibe-throwback' },
  dance: { emoji: '💃', label: 'Dance', className: 'vibe-dance' },
  anthem: { emoji: '✨', label: 'Anthem', className: 'vibe-anthem' },
};

const SOCIAL_META = {
  instagramUrl: { emoji: '📷', label: 'Instagram' },
  tiktokUrl: { emoji: '🎵', label: 'TikTok' },
  websiteUrl: { emoji: '🌐', label: 'Website' },
  bookingUrl: { emoji: '📅', label: 'Book me' },
};

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

function vibeBadge(vibe) {
  const meta = VIBE_META[vibe];
  if (!meta) return '';
  return `<span class="vibe-pill ${meta.className}">${meta.emoji} ${meta.label}</span>`;
}

// ---- Render DJ branding: photo, bio, accent color, social links ----
function renderBranding(info) {
  if (info.photoUrl) {
    djPhoto.src = info.photoUrl;
    djPhoto.alt = info.djName;
    djPhoto.style.display = 'block';
    djPhoto.onerror = () => { djPhoto.style.display = 'none'; };
  }

  if (info.bio) {
    djBio.textContent = info.bio;
    djBio.style.display = 'block';
  }

  if (info.accentColor && /^#[0-9a-fA-F]{6}$/.test(info.accentColor)) {
    document.documentElement.style.setProperty('--accent', info.accentColor);
    document.documentElement.style.setProperty('--accent-dim', info.accentColor);
    document.documentElement.style.setProperty('--accent-soft', info.accentColor + '29');
  }

  const linkKeys = ['instagramUrl', 'tiktokUrl', 'websiteUrl', 'bookingUrl'];
  const present = linkKeys.filter((k) => info[k]);
  if (present.length) {
    djLinks.innerHTML = present
      .map((k) => {
        const meta = SOCIAL_META[k];
        return `<a href="${escapeHtml(info[k])}" target="_blank" rel="noopener noreferrer">${meta.emoji} ${meta.label}</a>`;
      })
      .join('');
    djLinks.style.display = 'flex';
  }
}

// ---- Boot: verify the DJ page exists before wiring anything up ----
async function boot() {
  if (!SLUG) {
    notFoundView.style.display = 'block';
    return;
  }
  try {
    const res = await fetch(`${API_BASE}/info`);
    if (!res.ok) {
      notFoundView.style.display = 'block';
      return;
    }
    const info = await res.json();
    pageTitle.textContent = `🎧 ${info.djName}`;
    pageSub.textContent = 'Search, pick a track, send it to the DJ';
    document.title = `Request a Song — ${info.djName}`;
    renderBranding(info);
    guestApp.style.display = 'block';
    initApp();
  } catch {
    notFoundView.style.display = 'block';
  }
}

function initApp() {
  // ---- Tabs ----
  function activateTab(name) {
    tabs.forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
    searchView.style.display = name === 'search' ? 'block' : 'none';
    setlistView.style.display = name === 'setlist' ? 'block' : 'none';
    queueView.style.display = name === 'queue' ? 'block' : 'none';
    selectedView.style.display = 'none';
    selectedTrack = null;

    clearInterval(queuePollTimer);
    if (name === 'setlist') loadSetlist();
    if (name === 'queue') {
      loadLiveQueue();
      queuePollTimer = setInterval(loadLiveQueue, 5000);
    }
  }

  tabs.forEach((tab) => {
    tab.addEventListener('click', (e) => {
      e.preventDefault();
      activateTab(tab.dataset.tab);
    });
  });

  // ---- Now Playing (persistent across all tabs) ----
  async function loadNowPlaying() {
    try {
      const res = await fetch(`${API_BASE}/now-playing`);
      const np = await res.json();
      if (!np) {
        nowPlayingWrap.innerHTML = `<div class="now-playing-empty">🔇 Nothing on the deck yet — requests will show up here once the DJ hits play.</div>`;
        return;
      }
      nowPlayingWrap.innerHTML = `
        <div class="now-playing">
          <div class="vinyl"></div>
          <div class="np-meta">
            <div class="np-label"><span class="dot"></span> Now Playing</div>
            <div class="np-title">${escapeHtml(np.title)}</div>
            <div class="np-artist">${escapeHtml(np.artist)}</div>
          </div>
          <button class="hype-btn" id="hypeBtn">
            🔥
            <span class="hype-count">${np.hypeCount}</span>
          </button>
        </div>
      `;
      document.getElementById('hypeBtn').addEventListener('click', sendHype);
    } catch {
      // Silent fail on background poll.
    }
  }

  async function sendHype() {
    try {
      const res = await fetch(`${API_BASE}/now-playing/hype`, { method: 'POST' });
      if (!res.ok) return;
      const np = await res.json();
      const countEl = document.querySelector('#hypeBtn .hype-count');
      if (countEl) countEl.textContent = np.hypeCount;
    } catch {
      // ignore
    }
  }

  loadNowPlaying();
  setInterval(loadNowPlaying, 5000);

  // ---- Search tab ----
  function renderResults(tracks) {
    resultsEl.innerHTML = '';
    if (!tracks.length) return;
    emptyHint.style.display = 'none';

    tracks.forEach((t) => {
      const div = document.createElement('div');
      div.className = 'track';
      div.innerHTML = `
        <img src="${escapeHtml(t.artworkUrl || '')}" alt="" onerror="this.style.visibility='hidden'" />
        <div class="meta">
          <div class="title">${escapeHtml(t.title)}</div>
          <div class="artist">${escapeHtml(t.artist)}</div>
        </div>
      `;
      div.addEventListener('click', () => selectTrack(t));
      resultsEl.appendChild(div);
    });
  }

  async function runSearch(query) {
    const queryId = ++lastQueryId;
    if (!query) {
      resultsEl.innerHTML = '';
      emptyHint.textContent = 'Start typing to search for a song.';
      emptyHint.style.display = 'block';
      return;
    }
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
      const data = await res.json();
      if (queryId !== lastQueryId) return;
      if (!Array.isArray(data) || !data.length) {
        resultsEl.innerHTML = '';
        emptyHint.textContent = 'No songs found. Try a different search.';
        emptyHint.style.display = 'block';
        return;
      }
      renderResults(data);
    } catch {
      if (queryId !== lastQueryId) return;
      resultsEl.innerHTML = '';
      emptyHint.textContent = 'Search failed. Check your connection and try again.';
      emptyHint.style.display = 'block';
    }
  }

  searchInput.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    const query = searchInput.value.trim();
    debounceTimer = setTimeout(() => runSearch(query), 350);
  });

  // ---- Setlist tab ----
  function renderVibeFilters() {
    const present = [...new Set(fullSetlist.map((t) => t.vibe).filter(Boolean))];
    if (!present.length) {
      vibeFilterRow.style.display = 'none';
      return;
    }
    vibeFilterRow.style.display = 'flex';
    const chips = ['all', ...present];
    vibeFilterRow.innerHTML = chips
      .map((v) => {
        const label = v === 'all' ? 'All' : `${VIBE_META[v].emoji} ${VIBE_META[v].label}`;
        const active = v === activeVibeFilter ? 'active' : '';
        return `<button class="chip ${active}" data-vibe="${v}">${label}</button>`;
      })
      .join('');
    vibeFilterRow.querySelectorAll('.chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        activeVibeFilter = chip.dataset.vibe;
        renderVibeFilters();
        renderSetlistResults();
      });
    });
  }

  function renderSetlistResults() {
    const filtered = activeVibeFilter === 'all' ? fullSetlist : fullSetlist.filter((t) => t.vibe === activeVibeFilter);
    setlistResultsEl.innerHTML = '';
    if (!filtered.length) {
      setlistEmptyHint.textContent = fullSetlist.length
        ? 'No songs tagged with that vibe yet.'
        : "The DJ hasn't added any songs to tonight's setlist yet — try Search instead.";
      setlistEmptyHint.style.display = 'block';
      return;
    }
    setlistEmptyHint.style.display = 'none';
    filtered.forEach((t) => {
      const div = document.createElement('div');
      div.className = 'track';
      div.innerHTML = `
        <img src="${escapeHtml(t.artworkUrl || '')}" alt="" onerror="this.style.visibility='hidden'" />
        <div class="meta">
          <div class="title">${escapeHtml(t.title)}</div>
          <div class="artist">${escapeHtml(t.artist)}</div>
        </div>
        ${vibeBadge(t.vibe)}
      `;
      div.addEventListener('click', () => selectTrack(t));
      setlistResultsEl.appendChild(div);
    });
  }

  async function loadSetlist() {
    try {
      const res = await fetch(`${API_BASE}/setlist`);
      fullSetlist = await res.json();
      renderVibeFilters();
      renderSetlistResults();
    } catch {
      setlistEmptyHint.textContent = 'Could not load the setlist. Pull to refresh or try again.';
      setlistEmptyHint.style.display = 'block';
    }
  }

  // ---- Live queue tab ----
  function timeAgo(ts) {
    const secs = Math.floor((Date.now() - ts) / 1000);
    if (secs < 60) return 'just now';
    const mins = Math.floor(secs / 60);
    if (mins < 60) return `${mins}m ago`;
    return `${Math.floor(mins / 60)}h ago`;
  }

  async function loadLiveQueue() {
    try {
      const res = await fetch(`${API_BASE}/queue`);
      const items = (await res.json()).filter((i) => i.status === 'pending');

      liveQueueListEl.innerHTML = '';
      if (!items.length) {
        queueEmptyHint.style.display = 'block';
        return;
      }
      queueEmptyHint.style.display = 'none';

      const maxVotes = Math.max(...items.map((i) => i.votes), 1);

      items.forEach((item, idx) => {
        const pct = Math.round((item.votes / maxVotes) * 100);
        const div = document.createElement('div');
        div.className = 'request-card' + (idx === 0 ? ' top-request' : '');
        div.innerHTML = `
          <div class="queue-pos">#${idx + 1}</div>
          <img src="${escapeHtml(item.artworkUrl || '')}" alt="" onerror="this.style.visibility='hidden'" />
          <div class="meta">
            <div class="title">${escapeHtml(item.title)}</div>
            <div class="artist">${escapeHtml(item.artist)}</div>
            <div class="who">requested ${timeAgo(item.createdAt)}</div>
            <div class="vu-meter">
              <div class="vu-track"><div class="vu-fill" style="width:${pct}%"></div></div>
              <span class="vu-count">${item.votes}</span>
            </div>
          </div>
          <div class="actions">
            <button class="icon-btn upvote" title="Upvote this request" data-id="${item.id}">👍</button>
          </div>
        `;
        div.querySelector('.upvote').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          try {
            await fetch(`${API_BASE}/queue/${item.id}/upvote`, { method: 'POST' });
            await loadLiveQueue();
            showToast('Upvoted! 👍');
          } finally {
            btn.disabled = false;
          }
        });
        liveQueueListEl.appendChild(div);
      });
    } catch {
      // Silent fail on a background poll.
    }
  }

  // ---- Select + submit (shared by Search and Setlist tabs) ----
  function selectTrack(track) {
    selectedTrack = track;
    selectedTrackEl.innerHTML = `
      <img src="${escapeHtml(track.artworkUrl || '')}" alt="" onerror="this.style.visibility='hidden'" />
      <div class="meta">
        <div class="title">${escapeHtml(track.title)}</div>
        <div class="artist">${escapeHtml(track.artist)}</div>
      </div>
    `;
    nameInput.value = rememberedName;
    noteInput.value = '';
    selectedView.style.display = 'block';
  }

  backBtn.addEventListener('click', () => {
    selectedTrack = null;
    selectedView.style.display = 'none';
  });

  sendBtn.addEventListener('click', async () => {
    if (!selectedTrack) return;
    sendBtn.disabled = true;
    sendBtn.textContent = 'Sending…';

    rememberedName = nameInput.value.trim();

    try {
      const res = await fetch(`${API_BASE}/queue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          trackId: selectedTrack.trackId,
          title: selectedTrack.title,
          artist: selectedTrack.artist,
          artworkUrl: selectedTrack.artworkUrl,
          requestedBy: rememberedName,
          note: noteInput.value.trim(),
        }),
      });
      if (!res.ok) throw new Error('Request failed');
      const data = await res.json();

      if (data.duplicate) {
        showToast(`Already requested — added your vote! #${data.position} in queue (${data.votes} votes) 👍`);
      } else {
        showToast(`Request sent! You're #${data.position} in the queue 🎶`);
      }

      selectedTrack = null;
      selectedView.style.display = 'none';
      searchInput.value = '';
      resultsEl.innerHTML = '';
      emptyHint.textContent = 'Start typing to search for a song.';
      emptyHint.style.display = 'block';
    } catch {
      showToast('Could not send request — try again.');
    } finally {
      sendBtn.disabled = false;
      sendBtn.textContent = 'Send request to DJ';
    }
  });
}

let toastTimer = null;
function showToast(msg) {
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
}

boot();
