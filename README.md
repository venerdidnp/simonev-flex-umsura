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
   dengan password `AdminFlex2026!`; ganti password tersebut jika
   digunakan di luar lingkungan pengembangan.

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

## Cara Menjalankan Asisten AI (Groq)

Asisten AI tidak dijalankan sebagai server terpisah. Chatbot memakai
backend Django yang sama, lalu memanggil API Groq. Jadi pastikan backend
dan frontend sudah berjalan.

1. Pastikan sudah punya akun Groq dan buat API key di
   `https://console.groq.com/keys`.

2. Isi `.env` di root project:

   ```env
   GROQ_API_KEY=isi-api-key-di-sini
   GROQ_MODEL=openai/gpt-oss-120b
   GROQ_FALLBACK_MODEL=qwen/qwen3.8-27b
   GROQ_TIMEOUT_SECONDS=25
   ```

   Cukup `GROQ_API_KEY` yang wajib diisi; variabel model dan timeout
   sudah punya nilai default.

3. Restart backend karena perubahan `.env` tidak dibaca ulang otomatis:

   ```bash
   # Hentikan runserver dengan Ctrl+C, lalu jalankan lagi
   python manage.py runserver
   ```

4. Jalankan frontend di terminal lain jika belum:

   ```bash
   cd frontend
   npm run dev
   ```

5. Buka `http://localhost:5173`, login sebagai admin, lalu klik tombol
   **Tanya AI FLEX** di kanan bawah. Chat tersedia di semua halaman.

6. Contoh pertanyaan:

   ```text
   Berapa jumlah mahasiswa Fakultas Teknik?
   Ringkas skor NIM 00000000001
   Bandingkan NIM 00000000001 dengan 00000000002
   Apa aturan kelulusan FLEX yang aktif?
   ```

Jika perlu menguji koneksi Groq tanpa membuka browser:

```bash
python manage.py shell
```

```python
from flex.services.groq_client import chat_completion

chat_completion([{"role": "user", "content": "Balas hanya: OK"}])
```

Tanpa `GROQ_API_KEY`, aplikasi tetap berjalan tetapi endpoint chatbot
mengembalikan `503` dengan pesan bahwa asisten belum dikonfigurasi.
Endpoint chat tersedia di `POST /api/v1/chat` dan memerlukan sesi admin.
Riwayat chat disimpan sementara di browser (`sessionStorage`); hilang
saat tab ditutup atau admin logout.

### Jika Chatbot Error

- `503` dan pesan `Asisten AI belum dikonfigurasi`: isi
  `GROQ_API_KEY` di `.env`, lalu restart backend.
- `Konfigurasi API key Groq tidak valid`: cek kembali key di Groq
  Console.
- `Kuota Asisten AI sedang penuh`: batas Groq tercapai; tunggu beberapa
  saat lalu coba lagi.
- `Layanan Asisten AI sedang tidak tersedia`: cek koneksi internet
  server dan status layanan Groq, lalu coba lagi.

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
