"""Tool Asisten AI untuk dosen (TOEFL) dan tendik (Office Communication).

Hasil sengaja ringkas dan sudah diberi keterangan, agar model tidak salah
membaca angka (mis. penyebut persentase yang berbeda antara dosen & tendik).
"""

from django.db.models import Q

from flex.models import Fakultas, UnitKerja
from flex.services import dosen_service, tendik_service
from flex.services.errors import APIError


MAX_HASIL = 5
JENIS = ('dosen', 'tendik')

STATUS_DOSEN = {
    'TERCAPAI': 'Tercapai (lulus standar)',
    'PENDAMPINGAN': 'Belum tercapai (pendampingan)',
    'BELUM_TES': 'Belum pernah tes',
}
STATUS_TENDIK = {
    'LULUS': 'Lulus',
    'REMEDIAL': 'Belum lulus (remedial)',
    'BELUM_IKUT': 'Belum ikut pelatihan',
}


def _text(value):
    return '' if value is None else str(value)


def _jenis(arguments):
    jenis = _text(arguments.get('jenis')).strip().lower()
    return jenis if jenis in JENIS else None


def _aturan_dosen(aturan):
    return {
        'tes': 'TOEFL (skor final 310-677)',
        'batas_lulus': aturan['batas_lulus'],
        'target': (
            f"{aturan['target_persen']}% dosen mencapai skor final >= "
            f"{aturan['batas_lulus']} pada {aturan['target_tahun']}"
        ),
        'versi_aturan': aturan.get('versi'),
    }


def _aturan_tendik(aturan):
    return {
        'tes': 'Office Communication (nilai akhir 0-100)',
        'batas_lulus': aturan['batas_lulus'],
        'target': (
            f"{aturan['target_persen']}% peserta pelatihan lulus "
            f"(nilai >= {aturan['batas_lulus']})"
        ),
        'versi_aturan': aturan.get('versi'),
    }


def aturan_peserta():
    """Untuk tool aturan_aktif."""
    return {
        'dosen': _aturan_dosen(dosen_service.aturan_dosen()),
        'tendik': _aturan_tendik(tendik_service.aturan_tendik()),
    }


def _ringkas_dosen(item):
    terbaik = item['terbaik']
    return {
        'jenis': 'dosen',
        'nidn': item['nidn'],
        'nama': item['nama'],
        'fakultas': item['fakultas']['nama'],
        'prodi': (item.get('prodi') or {}).get('nama'),
        'status': STATUS_DOSEN.get(item['status'], item['status']),
        'skor_terbaik': (
            {
                'tahun': terbaik['tahun'],
                'skor_final': terbaik['skor_final'],
                'listening': terbaik['listening'],
                'structure': terbaik['structure'],
                'reading': terbaik['reading'],
            }
            if terbaik
            else None
        ),
        'riwayat': [
            {'tahun': skor['tahun'], 'skor_final': skor['skor_final']}
            for skor in item['skor']
        ],
    }


def _ringkas_tendik(item):
    terbaik = item['terbaik']
    return {
        'jenis': 'tendik',
        'nip': item['nip'],
        'nama': item['nama'],
        'unit_kerja': item['unit']['nama'],
        'status': STATUS_TENDIK.get(item['status'], item['status']),
        'nilai_terbaik': (
            {'tahun': terbaik['tahun'], 'nilai': terbaik['nilai']}
            if terbaik
            else None
        ),
        'riwayat': [
            {'tahun': skor['tahun'], 'nilai': skor['nilai']}
            for skor in item['skor']
        ],
    }


def tool_cari(arguments):
    jenis = _jenis(arguments)
    if jenis is None:
        return {'error': 'Jenis harus dosen atau tendik.'}
    keyword = _text(arguments.get('keyword')).strip()
    if not keyword:
        return {'error': 'Nama, NIDN, atau NIP wajib diisi.'}
    # NIDN/NIP sering ditulis dengan spasi atau titik.
    compact = ''.join(ch for ch in keyword if ch not in ' .-')
    q = compact if compact.isdigit() else keyword

    if jenis == 'dosen':
        data = dosen_service.list_dosen({'q': q, 'page_size': MAX_HASIL})
        aturan = _aturan_dosen(dosen_service.aturan_dosen())
        hasil = [_ringkas_dosen(item) for item in data['results']]
    else:
        data = tendik_service.list_tendik({'q': q, 'page_size': MAX_HASIL})
        aturan = _aturan_tendik(tendik_service.aturan_tendik())
        hasil = [_ringkas_tendik(item) for item in data['results']]

    if not hasil:
        return {'error': f'{jenis.title()} dengan kata kunci {keyword} tidak ditemukan.'}
    return {
        'jenis': jenis,
        'keyword': keyword,
        'jumlah_cocok': data['count'],
        'ditampilkan': len(hasil),
        'aturan': aturan,
        'catatan': 'Status memakai nilai tertinggi yang pernah dicapai.',
        'hasil': hasil,
    }


def _cocokkan(queryset, field_kode, nama):
    exact = queryset.filter(nama__iexact=nama).first()
    if exact is None and field_kode:
        exact = queryset.filter(**{f'{field_kode}__iexact': nama}).first()
    if exact is not None:
        return exact, []
    filters = Q(nama__icontains=nama)
    if field_kode:
        filters |= Q(**{f'{field_kode}__icontains': nama})
    matches = list(queryset.filter(filters).order_by('nama')[:4])
    if len(matches) == 1:
        return matches[0], []
    return None, matches


def _tahun_terakhir(tahunan, kunci_persen):
    if not tahunan:
        return None
    row = tahunan[-1]
    return {
        'tahun': row['tahun'],
        'n_tes_tahun_itu': row['n_tes'],
        'persen_kumulatif': row.get(kunci_persen),
        'catatan': (
            'Persentase kumulatif memakai nilai tertinggi sampai tahun itu; '
            'tahun berjalan bisa belum lengkap.'
        ),
    }


def _statistik_dosen(nama):
    kode = None
    if nama:
        fakultas, matches = _cocokkan(Fakultas.objects.all(), 'kode_fakultas', nama)
        if fakultas is None:
            return _tidak_cocok('Fakultas', nama, matches, 'kode_fakultas')
        kode = fakultas.kode_fakultas
    data = dosen_service.get_dashboard(kode)
    ringkasan = data['ringkasan']
    hasil = {
        'jenis': 'dosen',
        'lingkup': data['filter']['nama'],
        'aturan': _aturan_dosen(data['aturan']),
        'jumlah_dosen': ringkasan['jumlah_dosen'],
        'sudah_tes': ringkasan['n_tes'],
        'belum_tes': ringkasan['belum_tes'],
        'tercapai': ringkasan['tercapai'],
        'persen_tercapai': ringkasan['persen_tercapai'],
        'penyebut_persen': 'seluruh dosen terdaftar (termasuk yang belum tes)',
        'target_tercapai': ringkasan['target_tercapai'],
        'pendampingan': ringkasan['pendampingan'],
        'rata_rata_skor_final': ringkasan['rata_rata']['skor_final'],
        'tahun_terakhir': _tahun_terakhir(data['tahunan'], 'persen_tercapai'),
        'proyeksi': data['proyeksi'],
    }
    if data['kelompok']:
        kunci = 'per_fakultas' if data['filter']['tingkat'] == 'universitas' else 'per_prodi'
        hasil[kunci] = [
            {
                'nama': item['nama'],
                'jumlah_dosen': item['jumlah_dosen'],
                'tercapai': item['tercapai'],
                'persen_tercapai': item['persen_tercapai'],
            }
            for item in data['kelompok']
        ]
    return hasil


def _statistik_tendik(nama):
    id_unit = None
    if nama:
        unit, matches = _cocokkan(UnitKerja.objects.all(), None, nama)
        if unit is None:
            return _tidak_cocok('Unit kerja', nama, matches, 'id_unit')
        id_unit = unit.id_unit
    data = tendik_service.get_dashboard(id_unit)
    ringkasan = data['ringkasan']
    hasil = {
        'jenis': 'tendik',
        'lingkup': data['filter']['nama'],
        'aturan': _aturan_tendik(data['aturan']),
        'jumlah_tendik': ringkasan['jumlah_tendik'],
        'peserta_pelatihan': ringkasan['peserta'],
        'persen_partisipasi': ringkasan['persen_partisipasi'],
        'belum_ikut': ringkasan['belum_ikut'],
        'lulus': ringkasan['lulus'],
        'persen_lulus': ringkasan['persen_lulus'],
        'penyebut_persen': 'tendik yang sudah mengikuti pelatihan (bukan seluruh tendik)',
        'target_tercapai': ringkasan['target_tercapai'],
        'remedial': ringkasan['remedial'],
        'rata_rata_nilai': ringkasan['rata_rata'],
        'tahun_terakhir': _tahun_terakhir(data['tahunan'], 'persen_lulus'),
    }
    if data['peningkatan']:
        hasil['peningkatan_rata_rata'] = {
            **data['peningkatan'],
            'catatan': (
                'Selisih rata-rata nilai antar tahun; peserta tiap tahun bisa '
                'berbeda orang, jadi bukan kenaikan per orang.'
            ),
        }
    if data['kelompok']:
        hasil['per_unit'] = [
            {
                'unit_kerja': item['nama'],
                'jumlah_tendik': item['jumlah_tendik'],
                'peserta': item['peserta'],
                'lulus': item['lulus'],
                'persen_lulus': item['persen_lulus'],
            }
            for item in data['kelompok']
        ]
    return hasil


def _tidak_cocok(label, nama, matches, kunci):
    if matches:
        return {
            'error': (
                f'"{nama}" cocok dengan beberapa {label.lower()}. '
                'Sebutkan nama yang lebih spesifik.'
            ),
            'kandidat': [
                {'kode': getattr(item, kunci), 'nama': item.nama}
                for item in matches
            ],
        }
    return {'error': f'{label} {nama} tidak ditemukan.'}


def tool_statistik(arguments):
    jenis = _jenis(arguments)
    if jenis is None:
        return {'error': 'Jenis harus dosen atau tendik.'}
    nama = _text(arguments.get('nama')).strip()
    try:
        if jenis == 'dosen':
            return _statistik_dosen(nama)
        return _statistik_tendik(nama)
    except APIError as error:
        return {'error': error.detail}


def references(result):
    """Chip referensi di jendela chat (kunci 'nim' dipakai sebagai id)."""
    refs = []
    for item in result.get('hasil') or []:
        if item.get('jenis') == 'dosen':
            ident, label = item['nidn'], f"NIDN {item['nidn']}"
        else:
            ident, label = item['nip'], f"NIP {item['nip']}"
        refs.append(
            {
                'nim': f"{item['jenis']}:{ident}",
                'nama': item['nama'],
                'label': f"{label} · {item['nama']}",
            },
        )
    return refs


def fallback_answer(result):
    """Jawaban sederhana bila layanan AI gagal setelah tool dipanggil."""
    if result.get('hasil'):
        item = result['hasil'][0]
        if item['jenis'] == 'dosen':
            terbaik = item['skor_terbaik']
            nilai = (
                f"skor final terbaik {terbaik['skor_final']} ({terbaik['tahun']})"
                if terbaik
                else 'belum pernah tes'
            )
            ident = f"NIDN {item['nidn']}"
        else:
            terbaik = item['nilai_terbaik']
            nilai = (
                f"nilai terbaik {terbaik['nilai']} ({terbaik['tahun']})"
                if terbaik
                else 'belum ikut pelatihan'
            )
            ident = f"NIP {item['nip']}"
        return f"{item['nama']} ({ident}): {nilai}, status {item['status']}."
    if result.get('jenis') == 'dosen' and 'persen_tercapai' in result:
        return (
            f"TOEFL dosen {result['lingkup']}: {result['tercapai']} dari "
            f"{result['jumlah_dosen']} dosen ({result['persen_tercapai'] or '0'}%) "
            f"mencapai standar; target {result['aturan']['target']}."
        )
    if result.get('jenis') == 'tendik' and 'persen_lulus' in result:
        return (
            f"Office Communication tendik {result['lingkup']}: {result['lulus']} "
            f"dari {result['peserta_pelatihan']} peserta lulus "
            f"({result['persen_lulus'] or '0'}%); {result['belum_ikut']} tendik "
            'belum ikut pelatihan.'
        )
    return ''
