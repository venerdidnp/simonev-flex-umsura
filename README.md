# Sistem Informasi Monitoring dan Evaluasi Program FLEX

Pusat Bahasa UMSURA

**Tim:** Venerdi Dinarsa & Ryan Ardianto

## Kebutuhan

- Python 3.12 atau lebih baru
- Node.js 20.19 atau lebih baru
- SQLite (default), PostgreSQL/Supabase, atau MySQL
- Docker (hanya untuk deploy)

## Setup Backend

Jalankan dari root project.

1. Buat dan aktifkan virtual environment:

   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   ```

2. Install dependency:

   ```bash
   pip install -r requirements.txt
   ```

3. Buat file `.env` dari contoh:

   ```bash
   cp .env.example .env
   ```

   Isi minimal:

   ```env
   DEBUG=True
   SECRET_KEY=ganti-dengan-secret-key-acak
   ALLOWED_HOSTS=
   ```

   Buat `SECRET_KEY` acak dengan:

   ```bash
   python -c "import secrets; print(secrets.token_urlsafe(50))"
   ```

   Biarkan `DATABASE_URL` dan semua variabel `DB_*` kosong untuk memakai
   SQLite (`db.sqlite3`). Untuk PostgreSQL/Supabase, isi `DATABASE_URL`
   (lihat [Deploy](#deploy-render--supabase)). Untuk MySQL, isi
   `DB_ENGINE` dengan `django.db.backends.mysql` beserta nama database,
   user, password, host, dan port.

4. Jalankan migrasi:

   ```bash
   python manage.py migrate
   ```

5. (Opsional) Isi data dummy untuk pengembangan:

   ```bash
   python manage.py seed_dummy
   ```

   Gunakan `seed_dummy --reset` hanya jika ingin menghapus data FLEX
   yang sudah ada. Akun admin dummy dari seed adalah `admin_pusba`
   dengan password `AdminFlex2026!`. Perintah ini hanya berjalan saat
   `DEBUG=True` dan ditolak di server produksi.

   Untuk membuat akun admin (atau mengganti password akun yang lupa
   atau terkunci), jalankan:

   ```bash
   python manage.py buat_admin nama_admin
   ```

   Password diketik tanpa ditampilkan dan harus lolos aturan kekuatan
   password Django. Nonaktifkan akun dengan
   `python manage.py buat_admin nama_admin --nonaktifkan`.

6. Jalankan server backend:

   ```bash
   python manage.py runserver
   ```

   Backend tersedia di `http://127.0.0.1:8000`. API memakai prefix
   `/api/v1`.

## Menjalankan Frontend

Buka terminal kedua, lalu jalankan:

```bash
cd frontend
npm install
npm run dev
```

Buka `http://localhost:5173`. Frontend mengirim request `/api` ke
backend melalui proxy Vite, jadi backend harus tetap berjalan.

Jika `npm` di WSL mengarah ke Node.js Windows, gunakan Node.js yang
terpasang di WSL terlebih dahulu:

```bash
export PATH="$HOME/.nvm/versions/node/v24.22.2/bin:$PATH"
```

## Asisten AI (Groq)

Chatbot di Dashboard memakai Groq dan hanya aktif setelah API key diisi.

1. Buat API key di Groq Console.
2. Isi `.env`:

   ```env
   GROQ_API_KEY=isi-api-key-di-sini
   GROQ_MODEL=openai/gpt-oss-120b
   GROQ_FALLBACK_MODEL=qwen/qwen3.8-27b
   GROQ_TIMEOUT_SECONDS=25
   ```

3. Restart `python manage.py runserver` karena perubahan `.env` tidak
   dibaca ulang secara otomatis.

Tanpa `GROQ_API_KEY`, aplikasi tetap berjalan tetapi endpoint chatbot
mengembalikan `503`. Endpoint chat tersedia di `POST /api/v1/chat` dan
memerlukan sesi admin.

Catatan data: saat admin bertanya, data mahasiswa yang relevan (nama,
NIM, nilai) dikirim ke Groq untuk dijawab.

## Perintah Pemeriksaan

```bash
python manage.py check
cd frontend && npm run lint && npm run build
```

## Deploy (Render + Supabase)

Aplikasi dijalankan dengan Docker (`Dockerfile`): frontend di-build,
library PDF (WeasyPrint) dipasang, lalu `docker-entrypoint.sh`
menjalankan `migrate` dan Gunicorn (timeout 300 detik karena ekspor PDF
besar bisa lebih dari 2 menit di CPU kecil). Image yang sama bisa dipakai di server
lain (mis. STB ARM) tanpa mengubah kode.

Yang dibutuhkan: akun **GitHub** (repo boleh private), **Supabase**
(database), dan **Render** (aplikasi). Semuanya punya paket gratis.

### 1. Database di Supabase

1. Buat project baru di Supabase. Pilih region terdekat (mis.
   Singapore) dan simpan password database.
2. Buka **Connect**, pilih **Session pooler**, salin connection
   string-nya (port `5432`). Ganti `[YOUR-PASSWORD]` dengan password
   database. Jika password mengandung `@`, `/`, `#`, atau `:`, tulis
   dalam bentuk encode (`@` → `%40`, `/` → `%2F`, `#` → `%23`,
   `:` → `%3A`).

   ```text
   postgresql://postgres.xxxx:PASSWORD@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres
   ```

   Pakai Session pooler, bukan Direct connection: koneksi langsung
   Supabase memakai IPv6, sedangkan banyak hosting (termasuk paket
   gratis) hanya IPv4.

### 2. Pindahkan data lokal ke Supabase

Jalankan di laptop (folder project, virtualenv aktif).

1. Ekspor data dari SQLite lokal:

   ```bash
   python manage.py dumpdata \
       --exclude contenttypes --exclude auth.permission \
       --exclude sessions --exclude admin.logentry \
       -o data_flex.json
   ```

2. Buat tabel di Supabase lalu muat datanya (connection string hanya
   dipakai di terminal ini, tidak disimpan):

   ```bash
   export DATABASE_URL='postgresql://postgres.xxxx:PASSWORD@...pooler.supabase.com:5432/postgres'
   python manage.py migrate
   python manage.py loaddata data_flex.json
   ```

3. Akun admin ikut terbawa. Username boleh berupa email (mis.
   `pusba@um-surabaya.ac.id`). Pastikan tidak ada akun yang masih
   memakai password dummy `seed_dummy` di bawah; ganti password atau
   buat akun dengan:

   ```bash
   python manage.py buat_admin pusba@um-surabaya.ac.id
   unset DATABASE_URL
   ```

4. Hapus `data_flex.json` setelah selesai karena berisi data mahasiswa
   dan hash password (file ini sudah diabaikan Git).

### 3. Aplikasi di Render

1. Push repo ke GitHub.
2. Di Render: **New → Blueprint**, pilih repo ini. Render membaca
   `render.yaml` (web service Docker, paket free). Alternatif manual:
   **New → Web Service**, pilih repo, runtime **Docker**, plan **Free**.
3. Isi Environment variable:

   | Variabel | Isi |
   |---|---|
   | `DATABASE_URL` | connection string Supabase (langkah 1) |
   | `GROQ_API_KEY` | API key Groq |
   | `DEBUG` | `False` (sudah diisi blueprint) |
   | `SECRET_KEY` | dibuat otomatis oleh blueprint; jika manual, buat baru (jangan pakai yang dari laptop) |
   | `GUNICORN_WORKERS` | `1` (RAM paket free kecil) |
   | `SECURE_HSTS_SECONDS` | `3600` |

   `ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, dan `BEHIND_PROXY` untuk
   alamat `*.onrender.com` diatur otomatis. Jika memakai domain sendiri,
   tambahkan domain itu ke `ALLOWED_HOSTS` dan
   `CSRF_TRUSTED_ORIGINS=https://domain-anda`.
4. Deploy. Setiap push ke GitHub memicu deploy ulang. Migrasi database
   dijalankan otomatis saat aplikasi start.

### Batasan paket gratis

- **Render free** tidur setelah 15 menit tanpa pengunjung; akses
  berikutnya menunggu sekitar 1 menit. CPU kecil, jadi ekspor PDF besar
  (rekap semua kegiatan, kandidat semua mahasiswa) bisa lambat:
  ekspor per fakultas/kegiatan bila perlu. Jatah 750 jam/bulan cukup
  untuk satu web service.
- **Supabase free**: database 500 MB (data saat ini sekitar 2 MB).
  Project di-pause bila 7 hari tanpa aktivitas; Supabase mengirim email
  peringatan dan project bisa diaktifkan lagi dari dashboard tanpa
  kehilangan data.
- Aturan paket gratis bisa berubah sewaktu-waktu; cek halaman harga
  masing-masing layanan.

### Backup rutin

Minimal seminggu sekali, dari laptop:

```bash
export DATABASE_URL='postgresql://...'
python manage.py dumpdata \
    --exclude contenttypes --exclude auth.permission \
    --exclude sessions --exclude admin.logentry \
    -o backup/flex-$(date +%Y%m%d).json
unset DATABASE_URL
```

Folder `backup/` tidak ikut Git. Untuk memulihkan: `migrate` lalu
`loaddata` file backup ke database kosong.

### Menjalankan di server sendiri (mis. STB)

```bash
docker build -t simonev-flex .
docker run -d --name simonev-flex --restart unless-stopped \
    --env-file .env -p 8000:8000 simonev-flex
```

Isi `.env` sama seperti di Render (`DATABASE_URL` boleh tetap Supabase).
Agar bisa diakses dari luar dengan HTTPS tanpa port forwarding, pakai
Cloudflare Tunnel dan isi `BEHIND_PROXY=True`,
`ALLOWED_HOSTS=domain-anda`, `CSRF_TRUSTED_ORIGINS=https://domain-anda`.

## Deploy: frontend Vercel + backend STB

Frontend React di Vercel. Backend Django dan PostgreSQL di STB lewat
`docker-compose.stb.yml`. STB dibuka ke internet dengan **Tailscale
Funnel**: HTTPS gratis, alamat tetap (`nama-stb.nama-tailnet.ts.net`),
tanpa domain dan tanpa buka port router (tetap jalan walau kena CGNAT).

Vercel meneruskan semua `/api/...` ke STB (`frontend/vercel.json`).
Bagi browser, frontend dan API berada di satu alamat, jadi cookie
login dan CSRF bekerja seperti biasa tanpa pengaturan CORS.

### 1. Siapkan STB

Di STB (Armbian/Debian, arm64):

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER        # lalu logout-login
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up                    # buka link yang muncul, login
git clone <url-repo> simonev-flex && cd simonev-flex
```

### 2. Isi `.env` di STB

```bash
touch .env && chmod 600 .env
openssl rand -hex 24                                         # untuk POSTGRES_PASSWORD
python3 -c "import secrets; print(secrets.token_urlsafe(50))" # untuk SECRET_KEY
```

Isi `.env` (buat `SECRET_KEY` baru, jangan menyalin dari Railway atau laptop):

```text
SECRET_KEY=...
POSTGRES_PASSWORD=...
ALLOWED_HOSTS=nama-stb.nama-tailnet.ts.net
CSRF_TRUSTED_ORIGINS=https://nama-app.vercel.app
GROQ_API_KEY=...
GROQ_MODEL=openai/gpt-oss-120b
GROQ_FALLBACK_MODEL=qwen/qwen3.8-27b
GROQ_TIMEOUT_SECONDS=25
```

`DATABASE_URL`, `DEBUG=False`, `BEHIND_PROXY=True`, dan
`GUNICORN_WORKERS=1` sudah diatur oleh compose. Nama `ts.net` dan
`vercel.app` yang pasti baru diketahui di langkah 4 dan 6; isi
perkiraannya dulu, lalu perbaiki dan jalankan ulang
`docker compose -f docker-compose.stb.yml up -d`.

### 3. Jalankan backend

```bash
docker compose -f docker-compose.stb.yml up -d --build
docker compose -f docker-compose.stb.yml logs -f web   # tunggu "Booting worker"
curl -s -H 'X-Forwarded-Proto: https' -H 'Host: nama-stb.nama-tailnet.ts.net' \
    http://127.0.0.1:8000/api/v1/auth/login            # harus berisi csrfToken
```

Build pertama di STB lama karena frontend dan paket Python ikut di-build.

### 4. Buka ke internet dengan Tailscale Funnel

```bash
sudo tailscale funnel --bg 8000
tailscale funnel status          # menampilkan alamat https://....ts.net
```

Pertama kali, Tailscale meminta HTTPS dan Funnel diaktifkan; ikuti link
yang muncul. Cek dari HP (pakai data seluler):
`https://nama-stb.nama-tailnet.ts.net/api/v1/auth/login`.

### 5. Pindahkan data dari database lama

Di laptop, ekspor dari database production lama (Supabase/Railway):

```bash
export DATABASE_URL='postgresql://...'    # connection string database lama
python manage.py dumpdata \
    --exclude contenttypes --exclude auth.permission \
    --exclude sessions --exclude admin.logentry \
    -o backup/flex-pindah.json
unset DATABASE_URL
scp backup/flex-pindah.json <user>@<ip-stb>:~/simonev-flex/
```

Di STB (database baru sudah di-migrate otomatis saat web start):

```bash
docker compose -f docker-compose.stb.yml cp flex-pindah.json web:/tmp/flex-pindah.json
docker compose -f docker-compose.stb.yml exec web python manage.py loaddata /tmp/flex-pindah.json
docker compose -f docker-compose.stb.yml exec web rm /tmp/flex-pindah.json
rm flex-pindah.json
```

Hapus juga `backup/flex-pindah.json` di laptop setelah berhasil
(berisi data mahasiswa dan hash password). Akun admin ikut pindah.

### 6. Frontend di Vercel

1. Ganti `GANTI-NAMA-STB.GANTI-TAILNET.ts.net` di `frontend/vercel.json`
   dengan alamat dari langkah 4, commit, lalu push.
2. Di Vercel: **Add New → Project**, pilih repo ini.
   - **Root Directory**: `frontend`
   - **Framework Preset**: Vite (build `npm run build`, output `dist`)
   - Tidak perlu environment variable.
3. Deploy. Salin alamat `https://....vercel.app` ke
   `CSRF_TRUSTED_ORIGINS` di `.env` STB, lalu
   `docker compose -f docker-compose.stb.yml up -d`.

### Batasan dan perawatan

- Vercel menunggu jawaban dari STB paling lama **120 detik**. Karena itu
  PDF dibuat di latar belakang (`flex/services/pdf_tugas_service.py`):
  web langsung menjawab, menampilkan kemajuan, lalu membuka pratinjau
  saat PDF jadi. PDF dikerjakan satu per satu (paling banyak 3 antre);
  rekap ribuan baris tetap butuh beberapa menit di CPU STB.
- Isi `GUNICORN_WORKERS=2` dan `GUNICORN_THREADS=4` di `.env` STB (RAM
  1,75 GB cukup) agar web tetap lancar selama PDF dibuat.
- Kalau STB mati, listrik padam, atau internet rumah putus, web ikut
  tidak bisa dipakai (frontend tetap tampil, tetapi login gagal).
- Update aplikasi: `git pull` lalu
  `docker compose -f docker-compose.stb.yml up -d --build`.
- Backup database (simpan juga di luar STB):

  ```bash
  mkdir -p backup
  docker compose -f docker-compose.stb.yml exec -T db \
      pg_dump -U flex flex | gzip > backup/flex-$(date +%Y%m%d).sql.gz
  ```

## Catatan

- `.env` berisi secret dan sudah di-ignore Git. Jangan commit file tersebut.
- Produksi wajib memakai HTTPS. Saat `DEBUG=False`, cookie sesi hanya
  dikirim lewat HTTPS dan HTTP dialihkan ke HTTPS. Variabel terkait:
  - `BEHIND_PROXY=True` jika Django berada di belakang Nginx/Cloudflare
    yang mengirim `X-Forwarded-Proto` (tanpa ini terjadi redirect
    berulang). Otomatis aktif di Render.
  - `CSRF_TRUSTED_ORIGINS=https://domain-anda` jika login ditolak dengan
    pesan CSRF di balik proxy.
  - `SECURE_HSTS_SECONDS`: aktifkan setelah HTTPS stabil, mulai dari
    `3600`.
  - `HTTPS=False` hanya untuk server uji tanpa HTTPS.
- Tanpa Docker: `npm run build` di folder `frontend`, set `DEBUG=False`
  dan `ALLOWED_HOSTS`, lalu `./docker-entrypoint.sh` (atau Gunicorn
  dengan `--timeout 300`). Jika di belakang Nginx, naikkan juga
  `proxy_read_timeout 300s`.
- Buat akun admin produksi dengan `buat_admin`, jangan dengan
  `seed_dummy`.
