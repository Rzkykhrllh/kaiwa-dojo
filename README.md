# Kaiwa Dojo

Latihan kaiwa bahasa Jepang dengan AI (roleplay, koreksi, furigana, penilaian). Suara pakai Azure Speech (Nanami), AI pakai Claude API. API key disimpan di server, bukan di browser.

## Jalanin di komputer
```
npm install
cp .env.example .env     # isi key-nya
node --env-file=.env server.js
```
Buka http://localhost:3000 (username bebas, password = APP_PASSWORD).

## Yang perlu disiapkan
- **Azure Speech**: Azure Portal, Create resource, "Speech". Pilih paket Free F0 dan region Japan East. Salin Key 1 ke `AZURE_SPEECH_KEY`, region ke `AZURE_SPEECH_REGION`.
- **Claude API**: buat API key di console.anthropic.com, isi `ANTHROPIC_API_KEY`.
- **APP_PASSWORD**: wajib diisi kalau di-host publik, biar orang lain gak bisa makai kuota kamu.

## Deploy
Cukup satu service Node (atau pakai Dockerfile) di Render, Railway, Fly.io, VPS, dst. Isi lima variabel dari `.env.example` di pengaturan environment hosting-nya, start command `node server.js`. Pakai HTTPS (mic di browser butuh itu).

## Catatan
- Suara "Nanami" (Neural) masuk jatah gratis Azure F0 (0,5 juta karakter/bulan). "Nanami HD" berbayar.
- Pemakaian Claude API ditagih per token.
- Mic pakai Web Speech API bawaan browser: Chrome, Edge, Safari.
