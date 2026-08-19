/**
 * database.js
 * ---------------------------------------------------------
 * SQLite bağlantısını kurar ve tabloları (yoksa) oluşturur.
 * better-sqlite3 senkron API kullanır — bu ölçekte (tek kullanıcı,
 * düşük trafik) async karmaşıklığına hiç gerek yok, kod çok daha
 * okunaklı kalıyor.
 * ---------------------------------------------------------
 */

const path = require("path");
const Database = require("better-sqlite3");

// Veritabanı dosyasının konumu. Render.com'da persistent disk
// mount edildiğinde bu yolun disk üzerinde olması gerekir
// (bkz. DEPLOYMENT.md). DB_PATH env değişkeni ile override edilebilir.
const DB_PATH = process.env.DB_PATH || path.join(__dirname, "..", "data", "app.db");

// data/ klasörü yoksa oluştur (ilk çalıştırmada).
const fs = require("fs");
const dataDir = path.dirname(DB_PATH);
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL"); // eşzamanlı okuma/yazma güvenliği için

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS cycles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      start_date TEXT NOT NULL,           -- "YYYY-MM-DD", döngünün 1. günü
      actual_bleeding_days INTEGER,       -- gerçekleşen kanama süresi (nullable, sonradan doldurulabilir)
      actual_length INTEGER,              -- bu döngünün gerçek toplam uzunluğu (nullable; bir sonraki döngü başlayınca doldurulur)
      is_backfilled INTEGER DEFAULT 0,    -- geçmişe dönük mü girildi (1) yoksa "bugün başladı" ile mi (0)
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1), -- tek satırlık ayar tablosu, hep id=1
      cycle_length INTEGER NOT NULL DEFAULT 28,
      bleeding_length INTEGER NOT NULL DEFAULT 6,
      user_name TEXT DEFAULT 'Rümeysa',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS day_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL UNIQUE,          -- "YYYY-MM-DD"
      note TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Kullanıcı dostu aktivite günlüğü ("Geçmiş İşlemler")
    CREATE TABLE IF NOT EXISTS activity_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL DEFAULT (datetime('now')),
      message TEXT NOT NULL
    );

    -- Teknik sistem logu ("Gelişmiş / Sistem Günlüğü")
    CREATE TABLE IF NOT EXISTS system_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL DEFAULT (datetime('now')),
      level TEXT NOT NULL,                -- 'info' | 'warn' | 'error'
      message TEXT NOT NULL,
      detail TEXT                         -- JSON string: endpoint, stack özeti, vs.
    );
  `);

  // settings tablosunda satır yoksa varsayılan değerlerle oluştur.
  const existing = db.prepare("SELECT id FROM settings WHERE id = 1").get();
  if (!existing) {
    db.prepare(
      "INSERT INTO settings (id, cycle_length, bleeding_length) VALUES (1, 28, 6)"
    ).run();
  }
}

initSchema();

module.exports = db;
