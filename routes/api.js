/**
 * routes/api.js
 * ---------------------------------------------------------
 * Uygulamanın tüm veri API'leri burada. Tüm route'lar
 * requireAuth middleware'i arkasında (server.js'de bağlanıyor).
 * ---------------------------------------------------------
 */

const express = require("express");
const db = require("../db/database");
const calc = require("../db/cycleCalculator");
const { logActivity, logSystem, getActivityLog, getSystemLog } = require("../db/logger");

const router = express.Router();
router.use(express.json());

/**
 * Yardımcı: en son (en güncel start_date'e sahip) döngü kaydını getirir.
 */
function getLatestCycle() {
  return db.prepare("SELECT * FROM cycles ORDER BY start_date DESC, id DESC LIMIT 1").get();
}

/**
 * Yardımcı: mevcut ayarları getirir.
 */
function getSettings() {
  return db.prepare("SELECT * FROM settings WHERE id = 1").get();
}

// ---------------------------------------------------------
// GET /api/status — ana ekran için tüm güncel durumu tek seferde döner
// ---------------------------------------------------------
router.get("/status", (req, res) => {
  try {
    const settings = getSettings();
    const latestCycle = getLatestCycle();

    if (!latestCycle) {
      // Hiç döngü kaydı yok — ilk kurulum henüz tamamlanmamış olabilir.
      return res.json({ hasData: false, settings });
    }

    const status = calc.getCurrentCycleStatus(
      latestCycle.start_date,
      settings.cycle_length,
      settings.bleeding_length
    );

    res.json({
      hasData: true,
      settings,
      status,
      latestCycleStartDate: latestCycle.start_date,
      userName: settings.user_name,
    });
  } catch (err) {
    logSystem("error", "Durum hesaplanamadı", { endpoint: "/api/status", error: err.message });
    res.status(500).json({ error: "Durum yüklenirken bir hata oldu." });
  }
});

// ---------------------------------------------------------
// POST /api/onboarding — ilk kurulum: ayarları kaydet + isteğe bağlı ilk döngü tarihi
// body: { cycleLength, bleedingLength, userName?, firstPeriodDate? }
// ---------------------------------------------------------
router.post("/onboarding", (req, res) => {
  const { cycleLength, bleedingLength, userName, firstPeriodDate } = req.body;

  try {
    // Girdileri doğrula (calc.computePhaseLengths zaten kontrol ediyor
    // ama burada erken ve anlaşılır bir hata mesajı vermek istiyoruz).
    calc.computePhaseLengths(Number(cycleLength), Number(bleedingLength));

    const updateSettings = db.prepare(
      `UPDATE settings SET cycle_length = ?, bleeding_length = ?, user_name = COALESCE(?, user_name), updated_at = datetime('now') WHERE id = 1`
    );
    updateSettings.run(Number(cycleLength), Number(bleedingLength), userName || null);

    const startDate = firstPeriodDate || calc.getTodayStr();

    const existingCycle = getLatestCycle();
    if (!existingCycle) {
      db.prepare("INSERT INTO cycles (start_date, is_backfilled) VALUES (?, ?)").run(
        startDate,
        firstPeriodDate ? 1 : 0
      );
    }

    logActivity(
      `İlk kurulum tamamlandı (döngü: ${cycleLength} gün, kanama: ${bleedingLength} gün)`
    );

    res.json({ success: true });
  } catch (err) {
    logSystem("error", "Onboarding başarısız", { endpoint: "/api/onboarding", error: err.message });
    res.status(400).json({ error: err.message || "Kurulum kaydedilemedi." });
  }
});

// ---------------------------------------------------------
// POST /api/period-start — "Bugün Başladı" butonu
// body: { date? } — verilmezse bugünün tarihi kullanılır
// ---------------------------------------------------------
router.post("/period-start", (req, res) => {
  try {
    const { date } = req.body || {};
    const startDate = date || calc.getTodayStr();
    const isBackfilled = !!date && date !== calc.getTodayStr();

    const settings = getSettings();
    const previousCycle = getLatestCycle();

    // Çakışma kontrolü: yeni tarih, önceki döngü başlangıcına çok
    // yakınsa (örn. 2 günden az) kullanıcıyı nazikçe uyaralım ama
    // engellemeyelim (brief'in istediği gibi).
    let warning = null;
    if (previousCycle) {
      const gap = calc.diffInDays(previousCycle.start_date, startDate);
      if (gap < 2 && gap >= 0) {
        warning = "Bu tarih, önceki kaydettiğin başlangıca çok yakın görünüyor. Yine de kaydettim, istersen ayarlardan düzeltebilirsin.";
      } else if (gap < 0) {
        warning = "Bu tarih önceki kayıttan önceye denk geliyor. Yine de kaydettim, istersen geçmiş kayıtları ayarlardan gözden geçirebilirsin.";
      }
    }

    // Önceki döngünün gerçek uzunluğunu hesapla ve arşivle.
    if (previousCycle && !previousCycle.actual_length) {
      const actualLength = calc.diffInDays(previousCycle.start_date, startDate);
      if (actualLength > 0) {
        db.prepare("UPDATE cycles SET actual_length = ? WHERE id = ?").run(
          actualLength,
          previousCycle.id
        );
      }
    }

    db.prepare("INSERT INTO cycles (start_date, is_backfilled) VALUES (?, ?)").run(
      startDate,
      isBackfilled ? 1 : 0
    );

    const formattedDate = formatDateForHumans(startDate);
    logActivity(
      isBackfilled
        ? `Regl başlangıcı geçmişe dönük kaydedildi (${formattedDate})`
        : `Regl başlangıcı kaydedildi (${formattedDate})`
    );

    res.json({ success: true, warning });
  } catch (err) {
    logSystem("error", "Regl başlangıcı kaydedilemedi", { endpoint: "/api/period-start", error: err.message });
    res.status(500).json({ error: "Kaydedilirken bir hata oldu, lütfen tekrar dener misin?" });
  }
});

// ---------------------------------------------------------
// GET /api/cycles — geçmiş döngü listesi (takvim ve log için)
// ---------------------------------------------------------
router.get("/cycles", (req, res) => {
  try {
    const cycles = db.prepare("SELECT * FROM cycles ORDER BY start_date DESC").all();
    res.json({ cycles });
  } catch (err) {
    logSystem("error", "Döngü listesi alınamadı", { endpoint: "/api/cycles", error: err.message });
    res.status(500).json({ error: "Geçmiş kayıtlar yüklenemedi." });
  }
});

// ---------------------------------------------------------
// GET /api/settings — mevcut ayarları getir
// ---------------------------------------------------------
router.get("/settings", (req, res) => {
  res.json({ settings: getSettings() });
});

// ---------------------------------------------------------
// PUT /api/settings — döngü/kanama uzunluğunu güncelle
// ---------------------------------------------------------
router.put("/settings", (req, res) => {
  try {
    const { cycleLength, bleedingLength, userName } = req.body;
    const before = getSettings();

    calc.computePhaseLengths(Number(cycleLength), Number(bleedingLength));

    db.prepare(
      `UPDATE settings SET cycle_length = ?, bleeding_length = ?, user_name = COALESCE(?, user_name), updated_at = datetime('now') WHERE id = 1`
    ).run(Number(cycleLength), Number(bleedingLength), userName || null);

    if (before.cycle_length !== Number(cycleLength) || before.bleeding_length !== Number(bleedingLength)) {
      logActivity(
        `Döngü ayarları güncellendi (${before.cycle_length} gün → ${cycleLength} gün, kanama ${before.bleeding_length} gün → ${bleedingLength} gün)`
      );
    }

    res.json({ success: true, settings: getSettings() });
  } catch (err) {
    logSystem("error", "Ayarlar güncellenemedi", { endpoint: "/api/settings", error: err.message });
    res.status(400).json({ error: err.message || "Ayarlar kaydedilemedi." });
  }
});

// ---------------------------------------------------------
// GET/PUT /api/notes/:date — belirli bir güne not ekleme/okuma
// ---------------------------------------------------------
router.get("/notes/:date", (req, res) => {
  try {
    const note = db.prepare("SELECT * FROM day_notes WHERE date = ?").get(req.params.date);
    res.json({ note: note || null });
  } catch (err) {
    logSystem("error", "Not okunamadı", { endpoint: "/api/notes/:date", error: err.message });
    res.status(500).json({ error: "Not yüklenemedi." });
  }
});

router.put("/notes/:date", (req, res) => {
  try {
    const { note } = req.body;
    const { date } = req.params;
    db.prepare(
      `INSERT INTO day_notes (date, note, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(date) DO UPDATE SET note = excluded.note, updated_at = datetime('now')`
    ).run(date, note || "");
    res.json({ success: true });
  } catch (err) {
    logSystem("error", "Not kaydedilemedi", { endpoint: "/api/notes/:date", error: err.message });
    res.status(500).json({ error: "Not kaydedilemedi." });
  }
});

// ---------------------------------------------------------
// GET /api/logs/activity — "Geçmiş İşlemler"
// ---------------------------------------------------------
router.get("/logs/activity", (req, res) => {
  res.json({ logs: getActivityLog() });
});

// ---------------------------------------------------------
// GET /api/logs/system — "Sistem Günlüğü"
// ---------------------------------------------------------
router.get("/logs/system", (req, res) => {
  res.json({ logs: getSystemLog() });
});

/**
 * "YYYY-MM-DD" tarihini "12 Mart 2026" gibi insan diline çevirir.
 */
function formatDateForHumans(dateStr) {
  const months = [
    "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
    "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
  ];
  const [year, month, day] = dateStr.split("-").map(Number);
  return `${day} ${months[month - 1]} ${year}`;
}

module.exports = router;
