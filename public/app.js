/**
 * app.js
 * ---------------------------------------------------------
 * Ana uygulamanın tüm frontend mantığı. Framework yok, saf JS.
 * Bölümler:
 *  1) Yardımcılar (fetch wrapper, toast, tarih formatlama)
 *  2) Uygulama state'i ve boot sırası
 *  3) SVG halka çizimi (döngü göstergesi)
 *  4) Takvim render'ı
 *  5) Sheet (bottom sheet) açma/kapama
 *  6) Form handler'ları (onboarding, ayarlar, backfill, notlar)
 * ---------------------------------------------------------
 */

// -----------------------------------------------------------
// 1) YARDIMCILAR
// -----------------------------------------------------------

const PHASE_COLORS = {
  menstrual: '#B85450',
  follicular: '#D9A6A0',
  ovulation: '#C97B63',
  luteal: '#8C5B54',
};

const PHASE_LABELS = {
  menstrual: 'Kanama',
  follicular: 'Foliküler',
  ovulation: 'Ovülasyon',
  luteal: 'Luteal',
};

const MONTH_NAMES = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
];
const WEEKDAY_LABELS = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'];

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });

  if (res.status === 401) {
    window.location.href = '/login';
    throw new Error('Oturum süresi dolmuş.');
  }

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(data.error || 'Beklenmeyen bir hata oldu.');
  }
  return data;
}

let toastTimer = null;
function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('is-visible');
  }, 3200);
}

/** "YYYY-MM-DD" -> Date (yerel saat, saat dilimi kaymasız) */
function parseLocalDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

/** Date -> "YYYY-MM-DD" (yerel saat) */
function formatLocalDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function todayStr() {
  return formatLocalDate(new Date());
}

function formatDateForHumans(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return `${d} ${MONTH_NAMES[m - 1]} ${y}`;
}

function formatTimestamp(ts) {
  // SQLite datetime('now') -> "YYYY-MM-DD HH:MM:SS" (UTC). Kullanıcıya
  // yerel saatte, insan dilinde gösteriyoruz.
  if (!ts) return '';
  const isoish = ts.replace(' ', 'T') + 'Z';
  const d = new Date(isoish);
  if (isNaN(d.getTime())) return ts;
  const datePart = `${d.getDate()} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
  const timePart = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${datePart}, ${timePart}`;
}

// -----------------------------------------------------------
// 2) UYGULAMA STATE'İ VE BOOT SIRASI
// -----------------------------------------------------------

const state = {
  status: null,       // /api/status yanıtı
  cycles: [],          // tüm döngü kayıtları
  calendarMonth: new Date().getMonth(),
  calendarYear: new Date().getFullYear(),
  selectedDay: null,   // gün detay sheet'i için
};

async function boot() {
  try {
    const statusData = await api('/api/status');

    if (!statusData.hasData) {
      showOnboarding();
      return;
    }

    state.status = statusData;
    const cyclesData = await api('/api/cycles');
    state.cycles = cyclesData.cycles;

    showApp();
    renderAll();
  } catch (err) {
    document.getElementById('loading-screen').innerHTML =
      `<div style="text-align:center"><p>${err.message || 'Bir şeyler ters gitti.'}</p></div>`;
  }
}

function showOnboarding() {
  document.getElementById('loading-screen').classList.add('hidden');
  document.getElementById('onboarding-screen').classList.remove('hidden');
  document.getElementById('ob-first-date').value = todayStr();
}

function showApp() {
  document.getElementById('loading-screen').classList.add('hidden');
  document.getElementById('onboarding-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
}

async function refreshStatus() {
  const statusData = await api('/api/status');
  state.status = statusData;
  const cyclesData = await api('/api/cycles');
  state.cycles = cyclesData.cycles;
  renderAll();
}

function renderAll() {
  renderGreeting();
  renderRing();
  renderForecast();
  renderCtaButton();
  renderSummaryCards();
  renderCalendar();
}

// -----------------------------------------------------------
// 3) SVG HALKA ÇİZİMİ
// -----------------------------------------------------------

const RING_SIZE = 280;
const RING_CENTER = RING_SIZE / 2;
const RING_RADIUS = 118;
const RING_STROKE = 22;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function renderRing() {
  const { status } = state;
  const svg = document.getElementById('ring-svg');
  svg.innerHTML = '';

  const phases = status.status.phases;
  const cycleLength = status.status.cycleLength;
  const dayInCycle = status.status.dayInCycle;
  const currentPhase = status.status.currentPhase;

  // Fazları sabit sırayla çiz: kanama, foliküler, ovülasyon, luteal.
  // Her faz, gün sayısıyla orantılı bir yay olarak çizilir.
  const order = ['menstrual', 'follicular', 'ovulation', 'luteal'];
  const gapDegrees = 2.2; // fazlar arasında ince, zarif bir boşluk

  let cursorDay = 0; // 0-tabanlı, döngü başından itibaren geçen gün

  order.forEach((phaseKey) => {
    const phase = phases[phaseKey];
    if (!phase || phase.length <= 0) return;

    const startFraction = cursorDay / cycleLength;
    const endFraction = (cursorDay + phase.length) / cycleLength;
    cursorDay += phase.length;

    const arcLength = (endFraction - startFraction) * RING_CIRCUMFERENCE;
    const gapLength = (gapDegrees / 360) * RING_CIRCUMFERENCE;
    const visibleArc = Math.max(arcLength - gapLength, 2);

    const offset = RING_CIRCUMFERENCE - startFraction * RING_CIRCUMFERENCE;

    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('class', 'ring-segment');
    circle.setAttribute('cx', RING_CENTER);
    circle.setAttribute('cy', RING_CENTER);
    circle.setAttribute('r', RING_RADIUS);
    circle.setAttribute('stroke', PHASE_COLORS[phaseKey]);
    circle.setAttribute('stroke-width', RING_STROKE);
    circle.setAttribute('stroke-dasharray', `${visibleArc} ${RING_CIRCUMFERENCE - visibleArc}`);
    circle.setAttribute('stroke-dashoffset', offset);
    circle.dataset.phase = phaseKey;

    circle.addEventListener('click', () => {
      showRingTooltip(phaseKey);
    });

    svg.appendChild(circle);
  });

  // "Bugün" göstergesi: halka üzerinde küçük bir nokta.
  const todayFraction = (dayInCycle - 0.5) / cycleLength;
  const angle = todayFraction * 2 * Math.PI - Math.PI / 2; // -90deg offset ring'in kendi rotasyonuyla telafi edilir
  // Not: SVG'nin kendisi CSS'te -90deg döndürülüyor (12 yönünden başlasın diye),
  // o yüzden burada normal (0deg=saat 3 yönü) matematik kullanıp CSS rotasyonuna güveniyoruz.
  const dotAngle = todayFraction * 2 * Math.PI;
  const dotX = RING_CENTER + RING_RADIUS * Math.cos(dotAngle);
  const dotY = RING_CENTER + RING_RADIUS * Math.sin(dotAngle);

  const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  dot.setAttribute('class', 'ring-today-dot');
  dot.setAttribute('cx', dotX);
  dot.setAttribute('cy', dotY);
  dot.setAttribute('r', 7);
  dot.setAttribute('fill', '#FFFFFF');
  dot.setAttribute('stroke', '#3A2E2C');
  dot.setAttribute('stroke-width', 2.5);
  svg.appendChild(dot);

  // Merkez metin
  document.getElementById('ring-day').textContent = dayInCycle;
  const badge = document.getElementById('ring-phase-badge');
  badge.textContent = PHASE_LABELS[currentPhase];
  badge.style.background = PHASE_COLORS[currentPhase];

  renderRingLegend(currentPhase);
}

function renderRingLegend(currentPhase) {
  const legend = document.getElementById('ring-legend');
  legend.innerHTML = '';
  const order = ['menstrual', 'follicular', 'ovulation', 'luteal'];
  order.forEach((key) => {
    const item = document.createElement('div');
    item.className = 'ring-legend__item';
    item.style.opacity = key === currentPhase ? '1' : '0.55';
    item.innerHTML = `
      <span class="ring-legend__dot" style="background:${PHASE_COLORS[key]}"></span>
      ${PHASE_LABELS[key]}
    `;
    legend.appendChild(item);
  });
}

function showRingTooltip(phaseKey) {
  const tooltip = document.getElementById('ring-tooltip');
  const phase = state.status.status.phases[phaseKey];
  tooltip.textContent = `${PHASE_LABELS[phaseKey]} · ${phase.length} gün`;
  tooltip.classList.add('visible');
  clearTimeout(showRingTooltip._t);
  showRingTooltip._t = setTimeout(() => tooltip.classList.remove('visible'), 2000);
}

// -----------------------------------------------------------
// GREETING / FORECAST / CTA
// -----------------------------------------------------------

function renderGreeting() {
  const name = state.status.userName || 'Rümeysa';
  document.getElementById('greeting-name').textContent = name;
}

function renderForecast() {
  const s = state.status.status;
  const el = document.getElementById('forecast-text');
  const nextDate = formatDateForHumans(s.nextPeriodStart);

  if (s.daysUntilNextPeriod > 0) {
    el.innerHTML = `Sıradaki tahmini başlangıç: <strong>${nextDate}</strong> · ${s.daysUntilNextPeriod} gün sonra`;
  } else if (s.daysUntilNextPeriod === 0) {
    el.innerHTML = `Bugün regl başlangıcı için tahmini gün.`;
  } else {
    el.innerHTML = `Tahmini tarih geçti. Başladıysa aşağıdan kaydedebilirsin.`;
  }
}

function renderCtaButton() {
  const s = state.status.status;
  const btn = document.getElementById('period-start-btn');
  const hint = document.getElementById('cta-hint');

  if (s.isPeriodApproaching || s.daysUntilNextPeriod <= 0) {
    btn.classList.add('is-urgent');
    hint.textContent = 'Yaklaşıyor gibi görünüyor — başladığında buraya dokun.';
  } else {
    btn.classList.remove('is-urgent');
    hint.textContent = '';
  }
}

function renderSummaryCards() {
  const s = state.status.status;
  const container = document.getElementById('summary-cards');

  const lastCycle = state.cycles[0];
  const lastCycleLengthText = lastCycle && lastCycle.actual_length
    ? `${lastCycle.actual_length} gün sürdü`
    : 'devam ediyor';

  container.innerHTML = `
    <div class="summary-card">
      <div class="summary-card__label">Son başlangıç</div>
      <div class="summary-card__value">${formatDateForHumans(s.currentCycleAnchor)}</div>
    </div>
    <div class="summary-card">
      <div class="summary-card__label">Sıradaki tahmini</div>
      <div class="summary-card__value">${formatDateForHumans(s.nextPeriodStart)}</div>
    </div>
  `;
}

// -----------------------------------------------------------
// 4) TAKVİM
// -----------------------------------------------------------

function getPhaseForDate(dateStr) {
  // Bu tarihin hangi döngüye ve hangi güne denk geldiğini bulup
  // fazını hesaplar. cycles listesi en yeniden en eskiye sıralı.
  const { cycles, status } = state;
  const settings = status.settings;

  // Bu tarihten önce veya bu tarihte başlamış en yakın döngüyü bul.
  let anchorCycle = null;
  for (const cycle of cycles) {
    if (cycle.start_date <= dateStr) {
      anchorCycle = cycle;
      break;
    }
  }
  if (!anchorCycle) return null; // tarih ilk kayıttan önce

  const dayDiff = diffInDays(anchorCycle.start_date, dateStr);
  let cycleLen = settings.cycle_length;

  // Eğer bu döngünün gerçek uzunluğu kayıtlıysa (bir sonraki döngü
  // başlamışsa) onu kullan, yoksa mevcut ayarlardaki uzunluğu kullan.
  if (anchorCycle.actual_length) {
    cycleLen = anchorCycle.actual_length;
  }

  const dayInCycle = (dayDiff % cycleLen) + 1;
  if (dayDiff >= cycleLen && !anchorCycle.actual_length) {
    // Kayıtlı sonraki döngü yok ama tahmini süre dolmuş; yine de
    // ayarlardaki uzunluğa göre döngü tekrarı varsayıyoruz.
  }

  const bleedingLen = anchorCycle.actual_bleeding_days || settings.bleeding_length;
  const phases = computePhaseLengthsClient(cycleLen, bleedingLen);
  return getPhaseForDayClient(dayInCycle, phases);
}

function diffInDays(dateStr1, dateStr2) {
  const d1 = parseLocalDate(dateStr1);
  const d2 = parseLocalDate(dateStr2);
  return Math.round((d2.getTime() - d1.getTime()) / (24 * 60 * 60 * 1000));
}

// Backend'deki cycleCalculator.js ile birebir aynı mantık (frontend'de
// tekrar kodlanmış hali; takvimi anlık boyamak için sunucuya gitmeden
// hesaplıyoruz).
function computePhaseLengthsClient(cycleLength, bleedingLength) {
  const menstrualStart = 1;
  const menstrualEnd = Math.min(bleedingLength, cycleLength - 1);
  const lutealLength = Math.min(14, cycleLength - bleedingLength - 1);
  const lutealStart = cycleLength - lutealLength + 1;
  const lutealEnd = cycleLength;
  const remainingBeforeLuteal = lutealStart - 1 - menstrualEnd;
  const ovulationLength = remainingBeforeLuteal >= 3 ? 2 : 1;
  const ovulationEnd = lutealStart - 1;
  const ovulationStart = ovulationEnd - ovulationLength + 1;
  const follicularStart = menstrualEnd + 1;
  const follicularEnd = ovulationStart - 1;
  const follicularLength = Math.max(0, follicularEnd - follicularStart + 1);

  return {
    menstrual: { startDay: menstrualStart, endDay: menstrualEnd, length: bleedingLength },
    follicular: { startDay: follicularStart, endDay: follicularEnd, length: follicularLength },
    ovulation: { startDay: ovulationStart, endDay: ovulationEnd, length: ovulationLength },
    luteal: { startDay: lutealStart, endDay: lutealEnd, length: lutealLength },
  };
}

function getPhaseForDayClient(dayInCycle, phases) {
  if (dayInCycle >= phases.menstrual.startDay && dayInCycle <= phases.menstrual.endDay) return 'menstrual';
  if (phases.follicular.length > 0 && dayInCycle >= phases.follicular.startDay && dayInCycle <= phases.follicular.endDay) return 'follicular';
  if (dayInCycle >= phases.ovulation.startDay && dayInCycle <= phases.ovulation.endDay) return 'ovulation';
  return 'luteal';
}

function renderCalendar() {
  const { calendarMonth, calendarYear } = state;
  document.getElementById('cal-month-label').textContent = `${MONTH_NAMES[calendarMonth]} ${calendarYear}`;

  const grid = document.getElementById('calendar-grid');
  grid.innerHTML = '';

  WEEKDAY_LABELS.forEach((label) => {
    const el = document.createElement('div');
    el.className = 'calendar__weekday';
    el.textContent = label;
    grid.appendChild(el);
  });

  const firstOfMonth = new Date(calendarYear, calendarMonth, 1);
  // Pazartesi=0 olacak şekilde kaydır (JS'de Pazar=0 varsayılan).
  let leadingEmpty = firstOfMonth.getDay() - 1;
  if (leadingEmpty < 0) leadingEmpty = 6;

  for (let i = 0; i < leadingEmpty; i++) {
    const el = document.createElement('div');
    el.className = 'calendar__day is-empty';
    grid.appendChild(el);
  }

  const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();
  const today = todayStr();

  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(calendarYear, calendarMonth, day);
    const dateStr = formatLocalDate(date);
    const phase = getPhaseForDate(dateStr);

    const el = document.createElement('div');
    el.className = 'calendar__day';
    if (phase) el.classList.add(`phase-${phase}`);
    if (dateStr === today) el.classList.add('is-today');
    el.textContent = day;
    el.addEventListener('click', () => openDayDetail(dateStr));
    grid.appendChild(el);
  }

  renderCalendarLegend();
}

function renderCalendarLegend() {
  const legend = document.getElementById('calendar-legend');
  legend.innerHTML = '';
  const order = ['menstrual', 'follicular', 'ovulation', 'luteal'];
  order.forEach((key) => {
    const item = document.createElement('div');
    item.className = 'ring-legend__item';
    item.innerHTML = `<span class="ring-legend__dot" style="background:${PHASE_COLORS[key]}"></span>${PHASE_LABELS[key]}`;
    legend.appendChild(item);
  });
}

document.getElementById('cal-prev').addEventListener('click', () => {
  state.calendarMonth -= 1;
  if (state.calendarMonth < 0) {
    state.calendarMonth = 11;
    state.calendarYear -= 1;
  }
  renderCalendar();
});

document.getElementById('cal-next').addEventListener('click', () => {
  state.calendarMonth += 1;
  if (state.calendarMonth > 11) {
    state.calendarMonth = 0;
    state.calendarYear += 1;
  }
  renderCalendar();
});

// -----------------------------------------------------------
// 5) SHEET AÇMA / KAPAMA
// -----------------------------------------------------------

function openSheet(id) {
  document.getElementById(id).classList.add('is-open');
}

function closeSheet(id) {
  document.getElementById(id).classList.remove('is-open');
}

document.querySelectorAll('[data-close-sheet]').forEach((btn) => {
  btn.addEventListener('click', () => closeSheet(btn.dataset.closeSheet));
});

document.querySelectorAll('.overlay').forEach((overlay) => {
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.classList.remove('is-open');
  });
});

document.getElementById('settings-btn').addEventListener('click', () => {
  document.getElementById('cycle-settings-sub').textContent =
    `${state.status.settings.cycle_length} gün döngü, ${state.status.settings.bleeding_length} gün kanama`;
  openSheet('settings-overlay');
});

document.getElementById('open-cycle-settings').addEventListener('click', () => {
  document.getElementById('cs-cycle-length').value = state.status.settings.cycle_length;
  document.getElementById('cs-bleeding-length').value = state.status.settings.bleeding_length;
  closeSheet('settings-overlay');
  openSheet('cycle-settings-overlay');
});

document.getElementById('open-backfill').addEventListener('click', () => {
  document.getElementById('backfill-date').value = todayStr();
  document.getElementById('backfill-warning').classList.add('hidden');
  closeSheet('settings-overlay');
  openSheet('backfill-overlay');
});

document.getElementById('open-activity-log').addEventListener('click', async () => {
  closeSheet('settings-overlay');
  openSheet('activity-log-overlay');
  const listEl = document.getElementById('activity-log-list');
  listEl.innerHTML = '<p style="color:var(--ink-faint);font-size:14px;">Yükleniyor...</p>';
  try {
    const { logs } = await api('/api/logs/activity');
    if (logs.length === 0) {
      listEl.innerHTML = '<div class="empty-state"><h3>Henüz bir şey yok</h3><p>Uygulamada işlem yaptıkça burada görünecek.</p></div>';
      return;
    }
    listEl.innerHTML = logs.map((log) => `
      <div class="log-item">
        <div class="log-item__message">${escapeHtml(log.message)}</div>
        <div class="log-item__time">${formatTimestamp(log.timestamp)}</div>
      </div>
    `).join('');
  } catch (err) {
    listEl.innerHTML = `<p style="color:var(--phase-menstrual);font-size:14px;">${err.message}</p>`;
  }
});

document.getElementById('open-system-log').addEventListener('click', async () => {
  closeSheet('settings-overlay');
  openSheet('system-log-overlay');
  const listEl = document.getElementById('system-log-list');
  listEl.innerHTML = '<p style="color:var(--ink-faint);font-size:14px;">Yükleniyor...</p>';
  try {
    const { logs } = await api('/api/logs/system');
    if (logs.length === 0) {
      listEl.innerHTML = '<div class="empty-state"><h3>Kayıt yok</h3><p>Bu iyi bir işaret — henüz teknik bir sorun kaydedilmemiş.</p></div>';
      return;
    }
    listEl.innerHTML = logs.map((log) => `
      <div class="log-item is-system">
        <span class="log-item__level level-${log.level}">${log.level}</span>
        <div class="log-item__message">${escapeHtml(log.message)}</div>
        <div class="log-item__time">${formatTimestamp(log.timestamp)}</div>
        ${log.detail ? `<div class="log-item__detail">${escapeHtml(log.detail)}</div>` : ''}
      </div>
    `).join('');
  } catch (err) {
    listEl.innerHTML = `<p style="color:var(--phase-menstrual);font-size:14px;">${err.message}</p>`;
  }
});

document.getElementById('logout-btn').addEventListener('click', async () => {
  try {
    await api('/logout', { method: 'POST' });
    window.location.href = '/login';
  } catch (err) {
    window.location.href = '/login';
  }
});

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// -----------------------------------------------------------
// 6) FORM HANDLER'LARI
// -----------------------------------------------------------

// --- Onboarding ---
document.getElementById('onboarding-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errorEl = document.getElementById('onboarding-error');
  errorEl.classList.add('hidden');

  const cycleLength = Number(document.getElementById('ob-cycle-length').value);
  const bleedingLength = Number(document.getElementById('ob-bleeding-length').value);
  const firstPeriodDate = document.getElementById('ob-first-date').value;

  try {
    await api('/api/onboarding', {
      method: 'POST',
      body: JSON.stringify({ cycleLength, bleedingLength, firstPeriodDate }),
    });
    await boot();
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.remove('hidden');
  }
});

// --- "Bugün Başladı" ---
document.getElementById('period-start-btn').addEventListener('click', async () => {
  const btn = document.getElementById('period-start-btn');
  btn.textContent = 'Kaydediliyor...';
  try {
    const result = await api('/api/period-start', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    btn.textContent = 'Bugün Başladı';
    showToast('Kaydedildi. Döngün yenilendi 🌸');
    if (result.warning) {
      showToast(result.warning);
    }
    await refreshStatus();
  } catch (err) {
    btn.textContent = 'Bugün Başladı';
    showToast(err.message);
  }
});

// --- Döngü ayarları ---
document.getElementById('cycle-settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errorEl = document.getElementById('cycle-settings-error');
  errorEl.classList.add('hidden');

  const cycleLength = Number(document.getElementById('cs-cycle-length').value);
  const bleedingLength = Number(document.getElementById('cs-bleeding-length').value);

  try {
    await api('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ cycleLength, bleedingLength }),
    });
    closeSheet('cycle-settings-overlay');
    showToast('Ayarların güncellendi.');
    await refreshStatus();
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.remove('hidden');
  }
});

// --- Geçmişe dönük giriş ---
document.getElementById('backfill-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errorEl = document.getElementById('backfill-error');
  const warningEl = document.getElementById('backfill-warning');
  errorEl.classList.add('hidden');
  warningEl.classList.add('hidden');

  const date = document.getElementById('backfill-date').value;

  try {
    const result = await api('/api/period-start', {
      method: 'POST',
      body: JSON.stringify({ date }),
    });
    closeSheet('backfill-overlay');
    showToast('Geçmiş kayıt eklendi.');
    if (result.warning) {
      showToast(result.warning);
    }
    await refreshStatus();
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.remove('hidden');
  }
});

// --- Gün detay sheet'i ---
async function openDayDetail(dateStr) {
  state.selectedDay = dateStr;
  document.getElementById('day-detail-title').textContent = formatDateForHumans(dateStr);

  const phase = getPhaseForDate(dateStr);
  const subtitle = document.getElementById('day-detail-subtitle');
  subtitle.textContent = phase ? PHASE_LABELS[phase] + ' fazı' : 'Bu tarih için henüz veri yok';

  const noteField = document.getElementById('day-detail-note');
  noteField.value = '';
  try {
    const { note } = await api(`/api/notes/${dateStr}`);
    noteField.value = note ? note.note : '';
  } catch (err) {
    // sessizce geç, not olmayabilir
  }

  openSheet('day-detail-overlay');
}

document.getElementById('day-detail-save-note').addEventListener('click', async () => {
  const note = document.getElementById('day-detail-note').value;
  try {
    await api(`/api/notes/${state.selectedDay}`, {
      method: 'PUT',
      body: JSON.stringify({ note }),
    });
    showToast('Not kaydedildi.');
    closeSheet('day-detail-overlay');
  } catch (err) {
    showToast(err.message);
  }
});

document.getElementById('day-detail-mark-period').addEventListener('click', async () => {
  try {
    const result = await api('/api/period-start', {
      method: 'POST',
      body: JSON.stringify({ date: state.selectedDay }),
    });
    closeSheet('day-detail-overlay');
    showToast('Bu tarih regl başlangıcı olarak kaydedildi.');
    if (result.warning) showToast(result.warning);
    await refreshStatus();
  } catch (err) {
    showToast(err.message);
  }
});

// -----------------------------------------------------------
// BAŞLAT
// -----------------------------------------------------------
boot();
