#!/bin/sh
# Terapkan migrasi database lalu jalankan Gunicorn.
set -e

python manage.py migrate --noinput

# Timeout 300 detik: ekspor PDF besar (rekap semua kegiatan, ribuan
# mahasiswa) bisa lebih dari 2 menit di CPU kecil.
# Worker sedikit karena RAM paket gratis/STB kecil; atur lewat env bila perlu.
exec gunicorn config.wsgi:application \
    --bind "0.0.0.0:${PORT:-8000}" \
    --workers "${GUNICORN_WORKERS:-2}" \
    --threads "${GUNICORN_THREADS:-2}" \
    --timeout "${GUNICORN_TIMEOUT:-300}" \
    --access-logfile - \
    --error-logfile -
