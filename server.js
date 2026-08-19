/**
 * server.js
 * ---------------------------------------------------------
 * Uygulamanın giriş noktası. Express sunucusunu kurar, session
 * middleware'ini bağlar, route'ları ekler.
 * ---------------------------------------------------------
 */

require("dotenv").config();

const express = require("express");
const path = require("path");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);

const { router: authRouter, requireAuth } = require("./routes/auth");
const apiRouter = require("./routes/api");
const { logSystem } = require("./db/logger");

const app = express();
const PORT = process.env.PORT || 3000;

if (!process.env.SESSION_SECRET) {
  console.warn(
    "[UYARI] SESSION_SECRET .env dosyasında tanımlı değil. Lütfen .env.example dosyasına bakıp bir tane oluştur."
  );
}

// Session deposu — SQLite tabanlı, sunucu yeniden başlasa da
// oturumlar kaybolmasın diye. Aynı klasöre (data/) yazılır ki
// Render'daki persistent disk mount'unda kalıcı olsun.
const dataDir = path.join(__dirname, "data");

app.set("trust proxy", 1); // Render/nginx gibi reverse proxy arkasında doğru IP tespiti için

app.use(
  session({
    store: new SQLiteStore({ dir: dataDir, db: "sessions.sqlite" }),
    secret: process.env.SESSION_SECRET || "gelistirme-icin-gecici-anahtar",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 24 * 60 * 60 * 1000, // varsayılan: 1 gün, "beni hatırla" ile 30 güne çıkar
    },
  })
);

// Giriş sayfası ve login/logout işlemleri — auth gerektirmez.
app.use("/", authRouter);

// style.css, app.js ve login.html gibi paylaşılan varlıklar hem giriş
// öncesi hem de giriş sonrası kullanılıyor, bu yüzden auth kontrolünden
// ÖNCE, herkese açık şekilde sunuluyor. Bu klasörde kişisel veri içeren
// hiçbir dosya YOK — ana uygulama sayfası (index.html) bilinçli olarak
// bu klasörün dışında (views/) tutuluyor ve sadece aşağıda requireAuth
// arkasında elle sunuluyor; bu sayede public/ üzerinden dosya adıyla
// (örn. GET /index.html) auth'suz erişilemez.
app.use(express.static(path.join(__dirname, "public")));

app.use(requireAuth);

app.use("/api", apiRouter);

// Ana sayfa — sadece oturum açıksa görülebilir.
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "views", "index.html"));
});

// 404
app.use((req, res) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ error: "Bulunamadı." });
  }
  res.status(404).send("Sayfa bulunamadı.");
});

// Genel hata yakalayıcı — beklenmeyen her hatayı sistem loguna yazar.
app.use((err, req, res, next) => {
  logSystem("error", "Yakalanmamış hata", {
    endpoint: req.path,
    method: req.method,
    error: err.message,
    stack: err.stack ? err.stack.split("\n").slice(0, 5).join(" | ") : undefined,
  });
  if (req.path.startsWith("/api/")) {
    return res.status(500).json({ error: "Beklenmeyen bir hata oldu." });
  }
  res.status(500).send("Beklenmeyen bir hata oldu.");
});

app.listen(PORT, () => {
  console.log(`Rümeysa'nın uygulaması http://localhost:${PORT} adresinde çalışıyor 🌸`);
});
