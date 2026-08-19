# Deployment rehberi

Bu dosya, uygulamayı hem **Render.com** hem de kendi **VPS**'inde (Ubuntu) nasıl
yayına alacağını adım adım anlatıyor. İkisinden birini seç, ya da ileride
taşınmak istersen ikisini de sakla.

---

## Ortak adım: Şifre hash'i üretmek

Uygulamaya girecek şifreyi düz metin olarak hiçbir yere yazmıyoruz — bcrypt
ile hash'liyoruz. Her iki deployment yönteminde de bu adımı bir kere yapman
gerekiyor.

Bilgisayarında proje klasöründeyken (`npm install` çalıştırdıktan sonra):

```bash
npm run hash-password "seçtiğin-şifre"
```

veya doğrudan Node ile:

```bash
node -e "console.log(require('bcrypt').hashSync('seçtiğin-şifre', 10))"
```

Çıktı `$2b$10$...` gibi uzun bir metin olacak. Bunu `APP_PASSWORD_HASH`
olarak kullanacaksın (aşağıda ikisinde de anlatılıyor).

Ayrıca `SESSION_SECRET` için rastgele bir metin üret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## Yöntem 1 — Render.com

Render, sunucu yönetimiyle uğraşmak istemiyorsan en kolay yol.

### 1. Repoyu GitHub'a yükle
Projeyi bir GitHub reposuna push'la (private repo olabilir, sorun değil).

### 2. Render'da yeni Web Service oluştur
1. [render.com](https://render.com) → **New** → **Web Service**
2. GitHub reponu bağla, ilgili repoyu seç
3. Ayarlar:
   - **Name**: `rumeysa-regl-takip` (istediğin bir isim)
   - **Region**: sana en yakın olan (örn. Frankfurt)
   - **Branch**: `main`
   - **Runtime**: Node
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Instance Type**: Free (kişisel kullanım için yeterli, ama ücretsiz
     planlar bir süre kullanılmayınca uyku moduna geçebilir ve ilk açılış
     birkaç saniye sürebilir)

### 3. ⚠️ Persistent Disk ekle (ÇOK ÖNEMLİ)

Render'da her deploy, dosya sistemini sıfırlar. **Persistent disk eklemezsen,
her yeni deploy'da SQLite veritabanın (ve dolayısıyla tüm döngü geçmişi)
silinir.** Bunu atlama.

1. Web Service sayfasında **Disks** sekmesine git
2. **Add Disk**
3. Ayarlar:
   - **Name**: `data`
   - **Mount Path**: `/var/data`
   - **Size**: 1 GB (fazlasıyla yeterli)

### 4. Environment Variable'ları ekle
**Environment** sekmesinde şunları ekle:

| Key | Value |
|---|---|
| `APP_PASSWORD_HASH` | (yukarıda ürettiğin hash) |
| `SESSION_SECRET` | (yukarıda ürettiğin rastgele metin) |
| `NODE_ENV` | `production` |
| `DB_PATH` | `/var/data/app.db` |

`DB_PATH`'i mutlaka disk'i mount ettiğin klasörün altına (`/var/data/`)
göstermen gerekiyor, yoksa disk boşuna eklenmiş olur.

### 5. Deploy et
**Manual Deploy** → **Deploy latest commit**. Birkaç dakika içinde
`https://senin-servis-adin.onrender.com` adresinde canlı olacak.

### Güncelleme yapmak istersen
GitHub'a her push'ladığında Render otomatik olarak yeniden deploy eder
(otomatik deploy ayarı açıksa). Veritabanı persistent disk'te olduğu için
veriler korunur.

---

## Yöntem 2 — VPS (Ubuntu)

Kendi sunucunu (DigitalOcean, Hetzner, herhangi bir Ubuntu VPS) kullanmak
istersen.

### 1. Node.js kurulumu

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
node --version   # v20.x görmelisin
```

### 2. Projeyi sunucuya getir

```bash
cd /var/www   # veya tercih ettiğin bir klasör
git clone <repo-url> rumeysa-regl-takip
cd rumeysa-regl-takip
npm install
```

### 3. `.env` dosyasını oluştur

```bash
cp .env.example .env
nano .env
```

İçini doldur:

```
APP_PASSWORD_HASH=<yukarıda ürettiğin hash>
SESSION_SECRET=<yukarıda ürettiğin rastgele metin>
PORT=3000
NODE_ENV=production
```

`DB_PATH`'i boş bırakabilirsin — VPS'te disk zaten kalıcı, proje klasörü
içindeki `data/` klasörü yeterli.

### 4. pm2 ile çalıştır

pm2, uygulamanı arka planda ayakta tutar, sunucu yeniden başlasa bile
otomatik açılmasını sağlar.

```bash
sudo npm install -g pm2
pm2 start server.js --name rumeysa-regl-takip
pm2 save
pm2 startup   # çıkan komutu kopyalayıp çalıştır, bu sunucu reboot'ta pm2'yi otomatik başlatır
```

Kontrol etmek için:
```bash
pm2 status
pm2 logs rumeysa-regl-takip
```

### 5. nginx ile reverse proxy

Uygulama `localhost:3000`'de çalışıyor; nginx'i önüne koyup 80/443
portlarından erişilebilir yapacağız.

```bash
sudo apt-get install -y nginx
sudo nano /etc/nginx/sites-available/rumeysa-regl-takip
```

Şu içeriği yapıştır (`senin-domainin.com` yerine kendi domainini yaz):

```nginx
server {
    listen 80;
    server_name senin-domainin.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

Etkinleştir:
```bash
sudo ln -s /etc/nginx/sites-available/rumeysa-regl-takip /etc/nginx/sites-enabled/
sudo nginx -t   # hata yoksa devam et
sudo systemctl restart nginx
```

### 6. certbot ile ücretsiz SSL (önerilir)

Bir domainin sunucuya yönlendirilmiş olması gerekiyor (DNS A kaydı).

```bash
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d senin-domainin.com
```

Certbot, nginx ayarını otomatik günceller ve sertifikayı 90 günde bir
otomatik yeniler. Artık `https://senin-domainin.com` üzerinden erişebilirsin.

### 7. Basit firewall (ufw)

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
sudo ufw status
```

Bu, sadece SSH (22), HTTP (80) ve HTTPS (443) portlarını açık bırakır;
3000 portu dışarıdan erişilemez hale gelir (zaten nginx üzerinden proxy'leniyor).

### Güncelleme yapmak istersen

```bash
cd /var/www/rumeysa-regl-takip
git pull
npm install
pm2 restart rumeysa-regl-takip
```

---

## Her iki yöntemde de dikkat edilecekler

- `.env` dosyasını **asla** git'e commit etme (`.gitignore` zaten bunu
  engelliyor, ama kontrol et).
- Şifreni değiştirmek istersen: yeni hash'i üret, ilgili environment
  variable'ı güncelle, uygulamayı yeniden başlat.
- Veritabanı yedeklemek istersen, `data/app.db` dosyasını (Render'da
  persistent disk üzerindeki, VPS'te proje klasöründeki) kopyalaman yeterli.
