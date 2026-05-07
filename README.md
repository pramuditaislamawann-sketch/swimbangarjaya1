# Swim Bangar - Vercel Ready

Project ini sudah dirapikan agar bisa langsung di-upload ke GitHub lalu di-import ke Vercel.

## Deploy lewat GitHub + Vercel

1. Extract ZIP ini.
2. Upload semua isi folder ini ke repository GitHub.
3. Di Vercel, pilih **Add New Project** lalu import repository GitHub tersebut.
4. Gunakan pengaturan:
   - Framework Preset: **Other**
   - Install Command: `npm install`
   - Build Command: kosongkan
   - Output Directory: kosongkan
5. Klik **Deploy**.

## Environment Variables opsional untuk production

Aplikasi bisa berjalan tanpa database eksternal, tetapi data di Vercel tidak permanen jika hanya memakai file JSON. Untuk production, gunakan Postgres dan tambahkan environment variables berikut di Vercel:

```txt
DB_PROVIDER=postgres
DATABASE_URL=postgresql://USER:PASSWORD@HOST:PORT/DATABASE
PGSSL=require
NODE_VERSION=22
```

Jika belum memakai Postgres, kosongkan dulu environment variable database agar deploy bisa dicoba.

## File penting

- `api/index.js` dan `api/[...path].js`: entrypoint serverless Vercel.
- `server.js`: aplikasi Express utama.
- `vercel.json`: konfigurasi routing Vercel.
- `lib/`: logic keamanan, validasi, storage, dan monitoring.
- `frontend/`, `assets/`, `index.html`, `portal.html`, `app.js`, `styles.css`, `landing.css`: tampilan aplikasi.
- `db.json` dan `seed.json`: data awal saat belum memakai Postgres.
