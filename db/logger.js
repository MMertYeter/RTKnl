/**
 * logger.js
 * ---------------------------------------------------------
 * İKİ AYRI log sistemi burada yönetilir, birbirine KARIŞMAZ:
 *
 * 1) logActivity(message)
 *    "Geçmiş İşlemler" — kullanıcının anlayacağı, günlük dilde,
 *    sıcak yazılmış kayıtlar. activity_log tablosuna yazılır.
 *
 * 2) logSystem(level, message, detail)
 *    "Sistem Günlüğü" — teknik hata/anormallik kaydı. Hem
 *    system_log tablosuna hem de logs/system.log dosyasına
 *    (winston ile) yazılır, böylece dosya sistemi üzerinden de
 *    incelenebilir.
 * ---------------------------------------------------------
 */

const path = require("path");
const fs = require("fs");
const winston = require("winston");
const db = require("./database");

// logs/ klasörünü garanti altına al.
const logsDir = path.join(__dirname, "..", "logs");
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}

const winstonLogger = winston.createLogger({
  level: "info",
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.File({ path: path.join(logsDir, "system.log") }),
  ],
});

/**
 * Kullanıcı dostu aktivite kaydı ekler.
 * Örnek: logActivity("Regl başlangıcı kaydedildi (12 Mart)")
 */
function logActivity(message) {
  try {
    db.prepare("INSERT INTO activity_log (message) VALUES (?)").run(message);
  } catch (err) {
    // Aktivite logu yazılamazsa bile uygulama çökmemeli; en azından
    // sistem logunda bu durumu kaydetmeye çalış.
    logSystem("error", "Aktivite logu yazılamadı", { originalMessage: message, error: err.message });
  }
}

/**
 * Teknik sistem kaydı ekler (hem DB hem dosya).
 * @param {"info"|"warn"|"error"} level
 * @param {string} message
 * @param {object} [detail] - endpoint, stack özeti, vs.
 */
function logSystem(level, message, detail) {
  const detailStr = detail ? JSON.stringify(detail) : null;
  try {
    db.prepare(
      "INSERT INTO system_log (level, message, detail) VALUES (?, ?, ?)"
    ).run(level, message, detailStr);
  } catch (err) {
    // DB'ye yazamazsak sessizce yut, dosya logu yine de devam etsin.
  }
  winstonLogger.log(level === "warn" ? "warn" : level === "error" ? "error" : "info", message, detail || {});
}

/**
 * "Geçmiş İşlemler" listesini en yeniden en eskiye döner.
 */
function getActivityLog(limit = 200) {
  return db
    .prepare("SELECT * FROM activity_log ORDER BY id DESC LIMIT ?")
    .all(limit);
}

/**
 * Teknik sistem logunu en yeniden en eskiye döner.
 */
function getSystemLog(limit = 200) {
  return db
    .prepare("SELECT * FROM system_log ORDER BY id DESC LIMIT ?")
    .all(limit);
}

module.exports = {
  logActivity,
  logSystem,
  getActivityLog,
  getSystemLog,
};
