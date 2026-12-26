# RYUGAXMODS v4.0 — Sigma Monolith Setup Guide

## Struktur Folder
- `index.html` — Antarmuka 4-layer Sigma Monolith (Zero Emoji)
- `style.css` — Tema Matte Obsidian berlapis + responsif mobile/PC
- `app.js` — Client logic lengkap (Multi-App, QRIS Manual, Realtime, Command Palette Ctrl+K, Super Admin Suite)
- `config.js` — TEMPLATE SAJA (JANGAN timpa `config.js` asli di GitHub yang sudah jalan)
- `supabase-schema.sql` — Skema migrasi aman + RPC + bonus daftar 2 kredit
- `netlify.toml` — Config build & redirect `/api/verify/*`
- `netlify/functions/verify.js` — Serverless proxy agar `apikey` Supabase tersembunyi dari client app
- `assets/qris.png` — LETAKKAN gambar QRIS asli kamu di sini

## Langkah Pasang (5 Menit)
1. **Jalankan SQL di Supabase:** buka SQL Editor -> paste isi `supabase-schema.sql` -> klik **Run**. Aman untuk database lama (tidak menghapus data/akun).
2. **Upload QRIS Asli:** masukkan file QRIS kamu ke `assets/qris.png` di repo GitHub (atau isi URL gambar di menu **Command Center** setelah login Admin).
3. **Upload File ke GitHub:** replace `index.html`, `style.css`, `app.js`, `netlify.toml`, `netlify/functions/verify.js`, `.gitignore`. **Jangan timpa `config.js` lama yang sudah berisi URL & key Supabase asli kamu.**
4. **Opsional Endpoint Bersih `/api/verify/<slug>` di Netlify:**
   - Buka Netlify -> Site configuration -> Environment variables -> tambah:
     - `SUPABASE_URL` = URL project Supabase kamu
     - `SUPABASE_ANON_KEY` = Publishable / Anon key Supabase (bukan `service_role`)
   - Pastikan **Project Visibility** diset **Public** saat siap dihubungkan ke aplikasi client dari luar browser kamu.
   - Trigger **Deploys -> Clear cache and deploy site**.

## Cara Multi-Aplikasi & Link API
1. Login Admin -> buka menu **Aplikasi & API** -> klik **+ Tambah Aplikasi** (isi Nama, Slug unik seperti `ff-panel`, dan Prefix key seperti `FFP`).
2. Buka **Generate Key** -> pilih aplikasi target di dropdown -> terbitkan key. Key otomatis dikunci ke aplikasi itu (`APP_MISMATCH` jika dipakai di aplikasi lain).
3. Kembali ke **Aplikasi & API** -> klik **Kode Integrasi** pada kartu aplikasi (tersedia tab JS/Web, Python, C#, cURL, dan Netlify Link) atau **Copy Link API**.
4. Uji respons JSON langsung di **Extend & Revoke -> Live Verify API Simulator**.

## Cara Kerja QRIS Manual & Bonus 2 Kredit
- Member baru otomatis mendapat **2 kredit** saat mendaftar (bisa diubah kapan saja lewat **Command Center -> Bonus Kredit Saat Member Daftar Baru**).
- Saat member membuka **Beli Kredit**, panel menampilkan kotak peringatan wajib dengan format catatan transfer otomatis:
  `beli credit (username/email akun+jumlah kredit) bang`
- Setelah member kirim tiket, notifikasi masuk real-time ke menu **Antrean Top-Up** Admin. Cocokkan mutasi & catatan transfer, lalu klik **Approve** (kredit masuk otomatis) atau **Reject** (disertai alasan).
