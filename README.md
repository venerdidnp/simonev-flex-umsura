# Sistem Informasi Monitoring dan Evaluasi Program FLEX

Pusat Bahasa UMSURA

**Tim:** Venerdi Dinarsa & Ryan Ardianto

## Kebutuhan

- Python 3.12 atau lebih baru
- Node.js 20.19 atau lebih baru
- SQLite (default) atau MySQL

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

   Biarkan semua variabel `DB_*` kosong untuk memakai SQLite
   (`db.sqlite3`). Untuk MySQL, isi `DB_ENGINE` dengan
   `django.db.backends.mysql` beserta nama database, user, password,
   host, dan port.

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
memerlukan sesi admin.~

## Perintah Pemeriksaan

```bash
python manage.py check
cd frontend && npm run lint && npm run build
```

## Catatan

- `.env` berisi secret dan sudah di-ignore Git. Jangan commit file tersebut.
- Untuk produksi, jalankan `npm run build` di folder `frontend`, set
  `DEBUG=False` dan `ALLOWED_HOSTS`, lalu jalankan Gunicorn:
  `gunicorn config.wsgi:application --bind 0.0.0.0:8000`.
- Produksi wajib memakai HTTPS. Saat `DEBUG=False`, cookie sesi hanya
  dikirim lewat HTTPS dan HTTP dialihkan ke HTTPS. Variabel `.env` terkait:
  - `BEHIND_PROXY=True` jika Django berada di belakang Nginx/load
    balancer yang mengirim `X-Forwarded-Proto` (tanpa ini terjadi
    redirect berulang).
  - `CSRF_TRUSTED_ORIGINS=https://domain-anda` jika login ditolak dengan
    pesan CSRF di balik proxy.
  - `SECURE_HSTS_SECONDS`: aktifkan setelah HTTPS stabil, mulai dari
    `3600`.
  - `HTTPS=False` hanya untuk server uji tanpa HTTPS.
- Buat akun admin produksi dengan `buat_admin`, jangan dengan
  `seed_dummy`.
