/**
 * scripts/hash-password.js
 * ---------------------------------------------------------
 * Kullanım: node scripts/hash-password.js "seçtiğin-şifre"
 * Çıktıyı .env dosyasındaki APP_PASSWORD_HASH değişkenine yapıştır.
 * ---------------------------------------------------------
 */

const bcrypt = require("bcrypt");

const password = process.argv[2];

if (!password) {
  console.log("Kullanım: node scripts/hash-password.js \"şifren\"");
  process.exit(1);
}

const hash = bcrypt.hashSync(password, 10);
console.log("\nBunu .env dosyandaki APP_PASSWORD_HASH satırına yapıştır:\n");
console.log(hash);
console.log("");
