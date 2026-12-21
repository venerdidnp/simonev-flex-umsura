from django.urls import path, re_path

from flex.api import (
    aturan,
    audit,
    auth,
    chat,
    dashboard,
    dosen,
    impor,
    mahasiswa,
    rekap,
    rekomendasi,
    tendik,
)
from flex.api.common import json_error


app_name = 'flex_api'


def api_not_found(request, *args, **kwargs):
    return json_error('Endpoint API tidak ditemukan.', status=404)


urlpatterns = [
    path('auth/login', auth.login, name='auth-login'),
    path('auth/logout', auth.logout, name='auth-logout'),
    path('auth/me', auth.me, name='auth-me'),
    path('audit', audit.audit_list, name='audit-list'),
    path('chat', chat.chat, name='chat'),
    path('impor/template', impor.template, name='impor-template'),
    path(
        'impor/gabungan/template',
        impor.template_gabungan,
        name='impor-gabungan-template',
    ),
    path(
        'impor/gabungan/pratinjau',
        impor.pratinjau_gabungan,
        name='impor-gabungan-pratinjau',
    ),
    path(
        'impor/gabungan/<str:token>/koreksi',
        impor.koreksi_gabungan_view,
        name='impor-gabungan-koreksi',
    ),
    path(
        'impor/gabungan/<str:token>/konfirmasi',
        impor.konfirmasi_gabungan,
        name='impor-gabungan-konfirmasi',
    ),
    path('impor/pratinjau', impor.pratinjau, name='impor-pratinjau'),
    path(
        'impor/pratinjau/<str:token>',
        impor.batalkan_pratinjau,
        name='impor-pratinjau-delete',
    ),
    path(
        'impor/konfirmasi/<str:token>',
        impor.konfirmasi,
        name='impor-konfirmasi',
    ),
    path('impor/batch', impor.batch_list, name='impor-batch-list'),
    path(
        'impor/batch/<int:id_batch>/cancel',
        impor.batch_batal,
        name='impor-batch-cancel',
    ),
    path('batch', impor.batch_list, name='batch-list'),
    path(
        'batch/<int:id_batch>/batal',
        impor.batch_batal,
        name='batch-cancel',
    ),
    path('impor/skor', impor.skor_baru, name='impor-skor-create'),
    path(
        'impor/skor/<int:id_skor>',
        impor.skor_ubah,
        name='impor-skor-update',
    ),
    path(
        'impor/<str:token>/konfirmasi',
        impor.konfirmasi,
        name='impor-konfirmasi-alt',
    ),
    path(
        'impor/<str:token>',
        impor.batalkan_pratinjau,
        name='impor-pratinjau-delete-alt',
    ),
    path('skor', impor.skor_baru, name='skor-create'),
    path(
        'skor/<int:id_skor>',
        impor.skor_ubah,
        name='skor-update',
    ),
    path('mahasiswa', mahasiswa.mahasiswa_list, name='mahasiswa-list'),
    path(
        'mahasiswa/<str:nim>/tren',
        mahasiswa.mahasiswa_tren,
        name='mahasiswa-tren',
    ),
    path(
        'mahasiswa/<str:nim>',
        mahasiswa.mahasiswa_detail,
        name='mahasiswa-detail',
    ),
    path('dosen', dosen.dosen_list, name='dosen-list'),
    path('dosen/dashboard', dosen.dashboard, name='dosen-dashboard'),
    path('dosen/skor', dosen.skor_baru, name='dosen-skor-create'),
    path(
        'dosen/skor/<int:id_skor>',
        dosen.skor_ubah,
        name='dosen-skor-update',
    ),
    path('dosen/impor/template', dosen.template, name='dosen-template'),
    path('dosen/impor/pratinjau', dosen.pratinjau, name='dosen-pratinjau'),
    path(
        'dosen/impor/<str:token>/konfirmasi',
        dosen.konfirmasi,
        name='dosen-konfirmasi',
    ),
    path('dosen/<str:nidn>', dosen.dosen_detail, name='dosen-detail'),
    path('tendik', tendik.tendik_list, name='tendik-list'),
    path('tendik/dashboard', tendik.dashboard, name='tendik-dashboard'),
    path('tendik/skor', tendik.skor_baru, name='tendik-skor-create'),
    path(
        'tendik/skor/<int:id_skor>',
        tendik.skor_ubah,
        name='tendik-skor-update',
    ),
    path('tendik/impor/template', tendik.template, name='tendik-template'),
    path(
        'tendik/impor/pratinjau',
        tendik.pratinjau,
        name='tendik-pratinjau',
    ),
    path(
        'tendik/impor/<str:token>/konfirmasi',
        tendik.konfirmasi,
        name='tendik-konfirmasi',
    ),
    path('tendik/<str:nip>', tendik.tendik_detail, name='tendik-detail'),
    path('dashboard', dashboard.dashboard, name='dashboard'),
    path(
        'dashboard/terbaik',
        dashboard.terbaik,
        name='dashboard-terbaik',
    ),
    path(
        'dashboard/perbandingan',
        dashboard.perbandingan,
        name='dashboard-perbandingan',
    ),
    path('perbandingan', dashboard.perbandingan, name='perbandingan'),
    path('referensi', dashboard.referensi, name='referensi'),
    path('aturan', aturan.aturan_list, name='aturan-list'),
    path('aturan/<str:tujuan>', aturan.aturan_update, name='aturan-update'),
    path(
        'rekomendasi/hitung',
        rekomendasi.hitung,
        name='rekomendasi-hitung',
    ),
    path('rekap/pdf', rekap.rekap_pdf, name='rekap-pdf'),
    path('rekap/pdf/catat', rekap.rekap_pdf_catat, name='rekap-pdf-catat'),
    path('rekap/pdf/tugas', rekap.rekap_pdf_tugas, name='rekap-pdf-tugas'),
    path(
        'rekap/pdf/tugas/<str:tugas_id>',
        rekap.rekap_pdf_tugas_status,
        name='rekap-pdf-tugas-status',
    ),
    path(
        'rekap/pdf/tugas/<str:tugas_id>/unduh',
        rekap.rekap_pdf_tugas_unduh,
        name='rekap-pdf-tugas-unduh',
    ),
    re_path(r'^.*$', api_not_found, name='api-not-found'),
]
