# Rümeysa'nın Uygulaması

Kişisel regl döngüsü takip uygulaması. Tek kullanıcı için, sıcak ve özenli
bir tasarımla yapıldı.

## Özellikler

- Döngü uzunluğu ve kanama süresine göre otomatik faz hesaplama
  (kanama, foliküler, ovülasyon, luteal)
- Ana ekranda orantılı SVG halka göstergesi
- "Bugün Başladı" butonu ile tek dokunuşla kayıt
- Geçmişe dönük giriş desteği
- Aylık takvim görünümü, güne özel notlar
- Tek şifreli, bcrypt ile korunan giriş ekranı
- İki ayrı log sistemi: kullanıcı dostu "Geçmiş İşlemler" ve teknik
  "Sistem Günlüğü"

## Kurulum (yerel geliştirme)

Gereksinim: [Node.js](https://nodejs.org) 18 veya üstü.

```bash
# 1. Bağımlılıkları kur
npm install

# 2. .env dosyasını oluştur
cp .env.example .env

# 3. Şifreni hash'le ve .env'e ekle
npm run hash-password "seçtiğin-şifre"
# çıkan hash'i .env dosyasındaki APP_PASSWORD_HASH satırına yapıştır

# 4. SESSION_SECRET üret ve .env'e ekle
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# 5. Uygulamayı başlat
npm run dev
```

Tarayıcıda `http://localhost:3000` adresini aç.

## Proje yapısı

```
├── server.js              # Express giriş noktası
├── db/
│   ├── database.js        # SQLite bağlantısı ve şema
│   ├── cycleCalculator.js # Döngü/faz hesaplama mantığı (kritik modül)
│   └── logger.js          # İki ayrı log sistemi
├── routes/
│   ├── auth.js             # Giriş, oturum, rate limit
│   └── api.js               # Döngü, ayarlar, takvim, log API'leri
├── views/
│   └── index.html           # Ana uygulama (bilinçli olarak public/ dışında —
│                             #  sadece oturum açıkken sunulur)
├── public/
│   ├── login.html          # Giriş ekranı (herkese açık)
│   ├── style.css            # Tüm stiller (herkese açık)
│   └── app.js                # Frontend mantığı — SVG halka, takvim, formlar (herkese açık)
├── scripts/
│   └── hash-password.js    # Şifre hash'leme yardımcı script'i
├── .env.example
└── DEPLOYMENT.md           # Render.com ve VPS için deployment rehberi
```

## Yayına alma

Hem Render.com hem de kendi VPS'inde nasıl yayına alacağın için
[DEPLOYMENT.md](./DEPLOYMENT.md) dosyasına bak. Özellikle Render
kullanacaksan **persistent disk** bölümünü atlama — aksi halde her
deploy'da veritabanı sıfırlanır.

## Tasarım notları

- Renkler: krem zemin (`#FBF8F5`), mat kiremit-kırmızı/bordo faz tonları
- Fontlar: Fraunces (başlıklar), Inter (gövde metni)
- Halka göstergesi tamamen matematiksel olarak SVG ile çiziliyor —
  statik görsel değil, her faz gün sayısıyla orantılı açısal genişlikte

## Teknik detaylar

- **Backend**: Node.js + Express
- **Veritabanı**: SQLite (`better-sqlite3`, senkron API)
- **Oturum**: `express-session` + `connect-sqlite3` (SQLite tabanlı session store)
- **Şifre**: bcrypt hash, düz metin hiçbir yerde tutulmuyor
- **Tarih hesaplamaları**: tamamen yerel takvim günü bazlı, UTC kaymalarından
  kaçınmak için `cycleCalculator.js` içinde özel tarih yardımcıları kullanılıyor
