// ---- Templates: preset color/style combos a DJ can start from ----
const TEMPLATES = {
  minimal: {
    bgStyle: 'solid', bgColor: '#ffffff', bgColor2: '#ffffff',
    textColor: '#111111', qrDotColor: '#111111',
  },
  bold: {
    bgStyle: 'solid', bgColor: '#08080b', bgColor2: '#08080b',
    textColor: '#ffffff', qrDotColor: '#08080b',
  },
  elegant: {
    bgStyle: 'gradient', bgColor: '#1a1420', bgColor2: '#2d1b34',
    textColor: '#f5ead9', qrDotColor: '#1a1420',
  },
  party: {
    bgStyle: 'gradient', bgColor: '#ff2d95', bgColor2: '#ffb703',
    textColor: '#ffffff', qrDotColor: '#08080b',
  },
};

const QR_MARGIN_PX = { small: 4, medium: 10, large: 18 };

let me = null;
let settings = {
  format: 'tent',
  template: 'bold',
  bgStyle: 'solid',
  bgColor: '#08080b',
  bgColor2: '#08080b',
  textColor: '#ffffff',
  accentColor: '#ff5500',
  headline: 'Scan to Request a Song!',
  subtext: 'Tell us what to play next 🎧',
  showPhoto: true,
  showDjName: true,
  showBio: true,
  qrDotColor: '#08080b',
  qrMargin: 'medium',
  qrLogo: false,
};

// ---- Element refs ----
const formatRow = document.getElementById('formatRow');
const templateRow = document.getElementById('templateRow');
const headlineInput = document.getElementById('headlineInput');
const subtextInput = document.getElementById('subtextInput');
const bgColorPicker = document.getElementById('bgColorPicker');
const gradientToggle = document.getElementById('gradientToggle');
const bgColor2Picker = document.getElementById('bgColor2Picker');
const textColorPicker = document.getElementById('textColorPicker');
const accentColorPicker = document.getElementById('accentColorPicker');
const qrDotColorPicker = document.getElementById('qrDotColorPicker');
const qrMarginSelect = document.getElementById('qrMarginSelect');
const qrLogoToggle = document.getElementById('qrLogoToggle');
const showPhotoToggle = document.getElementById('showPhotoToggle');
const showDjNameToggle = document.getElementById('showDjNameToggle');
const showBioToggle = document.getElementById('showBioToggle');

const printBtn = document.getElementById('printBtn');
const downloadBtn = document.getElementById('downloadBtn');
const saveDesignBtn = document.getElementById('saveDesignBtn');

const printStage = document.getElementById('printStage');
const printCard = document.getElementById('printCard');
const cardPhoto = document.getElementById('cardPhoto');
const cardHeadline = document.getElementById('cardHeadline');
const cardSubtext = document.getElementById('cardSubtext');
const cardQr = document.getElementById('cardQr');
const cardQrLogo = document.getElementById('cardQrLogo');
const cardDjName = document.getElementById('cardDjName');
const cardBio = document.getElementById('cardBio');
const toast = document.getElementById('toast');

let toastTimer = null;
function showToast(msg) {
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
}

function hexToRgba(hex, alpha) {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// ---- Sync form controls to current settings (without triggering their own change events) ----
function syncControls() {
  formatRow.querySelectorAll('.po-choice').forEach((b) => b.classList.toggle('active', b.dataset.format === settings.format));
  templateRow.querySelectorAll('.po-choice').forEach((b) => b.classList.toggle('active', b.dataset.template === settings.template));
  headlineInput.value = settings.headline;
  subtextInput.value = settings.subtext;
  bgColorPicker.value = settings.bgColor;
  gradientToggle.checked = settings.bgStyle === 'gradient';
  bgColor2Picker.value = settings.bgColor2;
  bgColor2Picker.style.visibility = settings.bgStyle === 'gradient' ? 'visible' : 'hidden';
  textColorPicker.value = settings.textColor;
  accentColorPicker.value = settings.accentColor;
  qrDotColorPicker.value = settings.qrDotColor;
  qrMarginSelect.value = settings.qrMargin;
  qrLogoToggle.checked = settings.qrLogo;
  showPhotoToggle.checked = settings.showPhoto;
  showDjNameToggle.checked = settings.showDjName;
  showBioToggle.checked = settings.showBio;
}

function buildQrUrl() {
  const guestUrl = `${window.location.origin}/dj/${me.slug}`;
  const dot = settings.qrDotColor.replace('#', '');
  const margin = QR_MARGIN_PX[settings.qrMargin] ?? 10;
  const ecc = settings.qrLogo ? 'H' : 'M';
  return `https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=${encodeURIComponent(guestUrl)}&color=${dot}&bgcolor=ffffff&margin=${margin}&ecc=${ecc}&qzone=1`;
}

// ---- Render the preview card from current settings ----
function render() {
  printCard.className = `print-card format-${settings.format}`;

  const bg = settings.bgStyle === 'gradient'
    ? `linear-gradient(135deg, ${settings.bgColor}, ${settings.bgColor2})`
    : settings.bgColor;
  printCard.style.background = bg;
  printCard.style.color = settings.textColor;
  printCard.style.boxShadow = `0 0 0 2px ${hexToRgba(settings.accentColor, 0.9)}, 0 0 40px ${hexToRgba(settings.accentColor, 0.35)}`;

  cardHeadline.textContent = settings.headline || 'Scan to Request a Song!';
  cardHeadline.style.color = settings.textColor;
  cardSubtext.textContent = settings.subtext || '';
  cardSubtext.style.display = settings.subtext ? 'block' : 'none';
  cardSubtext.style.color = settings.textColor;

  if (settings.showPhoto && me.photoUrl) {
    cardPhoto.src = me.photoUrl;
    cardPhoto.style.display = 'block';
    cardPhoto.style.borderColor = settings.accentColor;
  } else {
    cardPhoto.style.display = 'none';
  }

  cardDjName.textContent = me.djName || '';
  cardDjName.style.display = settings.showDjName ? 'block' : 'none';
  cardDjName.style.color = settings.accentColor;

  cardBio.textContent = me.bio || '';
  cardBio.style.display = settings.showBio && me.bio ? 'block' : 'none';
  cardBio.style.color = settings.textColor;

  cardQr.src = buildQrUrl();

  if (settings.qrLogo && me.photoUrl) {
    cardQrLogo.src = me.photoUrl;
    cardQrLogo.style.display = 'block';
    cardQrLogo.style.borderColor = settings.accentColor;
  } else {
    cardQrLogo.style.display = 'none';
  }

  syncControls();
}

// ---- Wire up controls ----
formatRow.addEventListener('click', (e) => {
  const btn = e.target.closest('.po-choice');
  if (!btn) return;
  settings.format = btn.dataset.format;
  render();
});

templateRow.addEventListener('click', (e) => {
  const btn = e.target.closest('.po-choice');
  if (!btn) return;
  settings.template = btn.dataset.template;
  Object.assign(settings, TEMPLATES[settings.template]);
  render();
});

headlineInput.addEventListener('input', () => { settings.headline = headlineInput.value; render(); });
subtextInput.addEventListener('input', () => { settings.subtext = subtextInput.value; render(); });
bgColorPicker.addEventListener('input', () => { settings.bgColor = bgColorPicker.value; render(); });
gradientToggle.addEventListener('change', () => { settings.bgStyle = gradientToggle.checked ? 'gradient' : 'solid'; render(); });
bgColor2Picker.addEventListener('input', () => { settings.bgColor2 = bgColor2Picker.value; render(); });
textColorPicker.addEventListener('input', () => { settings.textColor = textColorPicker.value; render(); });
accentColorPicker.addEventListener('input', () => { settings.accentColor = accentColorPicker.value; render(); });
qrDotColorPicker.addEventListener('input', () => { settings.qrDotColor = qrDotColorPicker.value; render(); });
qrMarginSelect.addEventListener('change', () => { settings.qrMargin = qrMarginSelect.value; render(); });
qrLogoToggle.addEventListener('change', () => { settings.qrLogo = qrLogoToggle.checked; render(); });
showPhotoToggle.addEventListener('change', () => { settings.showPhoto = showPhotoToggle.checked; render(); });
showDjNameToggle.addEventListener('change', () => { settings.showDjName = showDjNameToggle.checked; render(); });
showBioToggle.addEventListener('change', () => { settings.showBio = showBioToggle.checked; render(); });

printBtn.addEventListener('click', () => window.print());

downloadBtn.addEventListener('click', async () => {
  downloadBtn.disabled = true;
  downloadBtn.textContent = 'Rendering…';
  try {
    const canvas = await html2canvas(printCard, { scale: 3, useCORS: true, backgroundColor: null });
    const link = document.createElement('a');
    link.download = `${me.slug}-${settings.format}-design.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('Downloaded ✓');
  } catch {
    showToast('Could not generate image — some images may block cross-origin capture. Try Print instead.');
  } finally {
    downloadBtn.disabled = false;
    downloadBtn.textContent = '⬇ Download PNG';
  }
});

saveDesignBtn.addEventListener('click', async () => {
  saveDesignBtn.disabled = true;
  saveDesignBtn.textContent = 'Saving…';
  try {
    const res = await fetch('/api/my/print-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    });
    if (!res.ok) throw new Error();
    showToast('Design saved ✓');
  } catch {
    showToast('Could not save — check your connection and try again.');
  } finally {
    saveDesignBtn.disabled = false;
    saveDesignBtn.textContent = 'Save design';
  }
});

// ---- Boot ----
async function boot() {
  try {
    const res = await fetch('/api/auth/me');
    if (!res.ok) {
      window.location.href = '/login';
      return;
    }
    me = await res.json();

    if (me.printSettings && typeof me.printSettings === 'object') {
      Object.assign(settings, me.printSettings);
    } else {
      settings.accentColor = me.accentColor || settings.accentColor;
      settings.showPhoto = Boolean(me.photoUrl);
      settings.showBio = Boolean(me.bio);
      settings.subtext = me.bio ? '' : settings.subtext;
    }

    render();
  } catch {
    window.location.href = '/login';
  }
}

boot();
