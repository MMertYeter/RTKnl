/**
 * routes/auth.js
 * ---------------------------------------------------------
 * Tek kullanıcılı giriş sistemi:
 * - Şifre .env'de bcrypt hash'i olarak tutulur (APP_PASSWORD_HASH).
 * - Başarılı girişte session'a "authenticated" bayrağı konur.
 * - Brute-force'a karşı basit rate limit uygulanır.
 * ---------------------------------------------------------
 */

const express = require("express");
const bcrypt = require("bcrypt");
const rateLimit = require("express-rate-limit");
const { logActivity, logSystem } = require("../db/logger");

const router = express.Router();

// Dakikada en fazla 8 giriş denemesi (IP başına). Kaba kuvvet
// saldırılarını yavaşlatmak için yeterli, meşru kullanıcıyı
// (yanlışlıkla birkaç kez yanlış şifre girse bile) kilitlemeyecek kadar gevşek.
const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Çok fazla deneme yapıldı. Lütfen bir dakika sonra tekrar dene." },
});

// GET /login — giriş sayfasını göster
router.get("/login", (req, res) => {
  if (req.session && req.session.authenticated) {
    return res.redirect("/");
  }
  res.sendFile("login.html", { root: "public" });
});

// POST /login — şifreyi doğrula
router.post("/login", loginLimiter, express.urlencoded({ extended: false }), express.json(), async (req, res) => {
  const { password, rememberMe } = req.body || {};

  if (!password || typeof password !== "string") {
    return res.status(400).json({ error: "Lütfen şifreni gir." });
  }

  const passwordHash = process.env.APP_PASSWORD_HASH;
  if (!passwordHash) {
    logSystem("error", "APP_PASSWORD_HASH tanımlı değil", { endpoint: "/login" });
    return res.status(500).json({ error: "Sunucu yapılandırma hatası. Lütfen daha sonra tekrar dene." });
  }

  try {
    const match = await bcrypt.compare(password, passwordHash);
    if (!match) {
      return res.status(401).json({ error: "Şifre hatalı, tekrar dener misin?" });
    }

    req.session.authenticated = true;

    // "Beni hatırla" işaretliyse session süresini 30 güne uzat,
    // değilse tarayıcı kapanınca sona erecek şekilde bırak.
    if (rememberMe) {
      req.session.cookie.maxAge = 30 * 24 * 60 * 60 * 1000; // 30 gün
    }

    logActivity("Giriş yapıldı");
    res.json({ success: true });
  } catch (err) {
    logSystem("error", "Giriş sırasında beklenmeyen hata", {
      endpoint: "/login",
      error: err.message,
    });
    res.status(500).json({ error: "Beklenmeyen bir hata oldu. Lütfen tekrar dene." });
  }
});

// POST /logout — oturumu kapat
router.post("/logout", (req, res) => {
  req.session.destroy(() => {
    res.json({ success: true });
  });
});

/**
 * Diğer route'ları korumak için kullanılacak middleware.
 * Oturum yoksa API isteklerinde 401, sayfa isteklerinde /login'e yönlendirir.
 */
function requireAuth(req, res, next) {
  if (req.session && req.session.authenticated) {
    return next();
  }
  if (req.path.startsWith("/api/")) {
    return res.status(401).json({ error: "Oturum süresi dolmuş. Lütfen tekrar giriş yap." });
  }
  return res.redirect("/login");
}

module.exports = { router, requireAuth };
