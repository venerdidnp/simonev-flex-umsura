from django.db import models


class Jalur(models.TextChoices):
    """Jalur Program FLEX. Kode FAI = FSIP (Bahasa Arab); label tampil FSIP."""

    NON_FAI = 'NON_FAI', 'Non-FSIP (TOEIC)'
    FAI = 'FAI', 'FSIP (TOAFL)'


class Peserta(models.TextChoices):
    """Jenis peserta Program FLEX."""

    MAHASISWA = 'MAHASISWA', 'Mahasiswa'
    DOSEN = 'DOSEN', 'Dosen'
    TENDIK = 'TENDIK', 'Tendik'


class Fakultas(models.Model):
    kode_fakultas = models.CharField(max_length=10, primary_key=True)
    nama = models.CharField(max_length=100, unique=True)
    # Menentukan tes dan aturan kelulusan yang berlaku bagi mahasiswanya.
    jalur = models.CharField(
        max_length=10,
        choices=Jalur.choices,
        default=Jalur.NON_FAI,
    )
    # Kode fakultas di NIM (setelah 4 digit angkatan), mis. Fakultas
    # Teknik = '13'. Umumnya 2 digit; FKG 3 digit ('110', NIM 12 digit).
    kode_nim = models.CharField(
        max_length=3,
        unique=True,
        null=True,
        blank=True,
    )

    class Meta:
        verbose_name_plural = 'Fakultas'

    def __str__(self):
        return f'{self.kode_fakultas} - {self.nama}'


class Prodi(models.Model):
    kode_prodi = models.CharField(max_length=10, primary_key=True)
    nama = models.CharField(max_length=100)
    kode_fakultas = models.ForeignKey(Fakultas, on_delete=models.CASCADE)
    # Kode prodi di NIM (2 digit sebelum nomor urut), mis. S1 Informatika
    # = '37'.
    kode_nim = models.CharField(max_length=2, null=True, blank=True)
    # Kode fakultas di NIM jika prodi ini memakai kode yang berbeda dari
    # Fakultas.kode_nim, mis. D3 di FIK = '06' (S1 = '16').
    # Kosong = pakai kode fakultasnya. Pasangan (kode fakultas efektif,
    # kode_nim) harus unik; dicek oleh NimResolver.
    kode_nim_fakultas = models.CharField(max_length=3, null=True, blank=True)

    class Meta:
        verbose_name_plural = 'Prodi'
        constraints = [
            models.UniqueConstraint(
                fields=('kode_fakultas', 'kode_nim_fakultas', 'kode_nim'),
                name='unique_prodi_kode_nim',
            ),
        ]

    @property
    def kode_nim_fakultas_efektif(self):
        return self.kode_nim_fakultas or self.kode_fakultas.kode_nim

    def __str__(self):
        return f'{self.kode_prodi} - {self.nama}'


class Mahasiswa(models.Model):
    # 11 digit (AAAA FF PP NNN), atau 12 digit untuk FKG (AAAA FFF PP NNN).
    nim = models.CharField(max_length=12, primary_key=True)
    nama = models.CharField(max_length=100, db_index=True)
    kode_prodi = models.ForeignKey(Prodi, on_delete=models.CASCADE)
    angkatan = models.SmallIntegerField()
    # Batch impor yang mendaftarkan mahasiswa ini (kosong jika input lain).
    # Saat batch dibatalkan, mahasiswa tanpa skor tersisa ikut dihapus.
    id_batch_daftar = models.ForeignKey(
        'BatchImpor',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='mahasiswa_didaftarkan',
    )

    class Meta:
        verbose_name_plural = 'Mahasiswa'

    def __str__(self):
        return f'{self.nim} - {self.nama}'


class JenisTes(models.Model):
    kode_tes = models.CharField(max_length=25, primary_key=True)
    # Satu tes per semester untuk tiap jalur.
    semester = models.SmallIntegerField()
    jalur = models.CharField(
        max_length=10,
        choices=Jalur.choices,
        default=Jalur.NON_FAI,
    )
    nama = models.CharField(max_length=50)
    nilai_min = models.DecimalField(max_digits=6, decimal_places=2)
    nilai_maks = models.DecimalField(max_digits=6, decimal_places=2)

    class Meta:
        verbose_name_plural = 'Jenis Tes'
        constraints = [
            models.UniqueConstraint(
                fields=('jalur', 'semester'),
                name='unique_jenis_tes_jalur_semester',
            ),
        ]

    def __str__(self):
        return f'Semester {self.semester} - {self.nama}'


class Admin(models.Model):
    id_admin = models.AutoField(primary_key=True)
    username = models.CharField(max_length=50, unique=True)
    password_hash = models.CharField(max_length=255)
    gagal_masuk = models.SmallIntegerField(default=0)
    terkunci_hingga = models.DateTimeField(null=True, blank=True)
    aktif = models.BooleanField(default=True)

    class Meta:
        verbose_name_plural = 'Admin'

    def __str__(self):
        return self.username


class BatchImpor(models.Model):
    class Status(models.TextChoices):
        AKTIF = 'AKTIF', 'Aktif'
        DIBATALKAN = 'DIBATALKAN', 'Dibatalkan'

    id_batch = models.BigAutoField(primary_key=True)
    peserta = models.CharField(
        max_length=10,
        choices=Peserta.choices,
        default=Peserta.MAHASISWA,
    )
    # Kosong untuk batch dosen/tendik (tidak memakai JenisTes mahasiswa).
    kode_tes = models.ForeignKey(
        JenisTes,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
    )
    nama_berkas = models.CharField(max_length=255)
    waktu = models.DateTimeField(auto_now_add=True)
    id_admin = models.ForeignKey(Admin, on_delete=models.PROTECT)
    jumlah_valid = models.IntegerField()
    jumlah_ditolak = models.IntegerField()
    # Selalu 1 (tidak ada tes ulang); 2 hanya pada data lama.
    percobaan = models.PositiveSmallIntegerField(default=1)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.AKTIF,
    )

    class Meta:
        verbose_name_plural = 'Batch Impor'

    def __str__(self):
        return f'{self.nama_berkas} ({self.status})'


class Skor(models.Model):
    class Sumber(models.TextChoices):
        IMPOR = 'IMPOR', 'Impor'
        MANUAL = 'MANUAL', 'Manual'

    id_skor = models.BigAutoField(primary_key=True)
    nim = models.ForeignKey(Mahasiswa, on_delete=models.CASCADE)
    kode_tes = models.ForeignKey(JenisTes, on_delete=models.PROTECT)
    nilai = models.DecimalField(max_digits=6, decimal_places=2)
    # Komponen tes berskala TOEIC (Non-FSIP: Mapping S1, TOEIC Pembelajaran
    # S4, Public Test): nilai = listening + reading, dihitung sistem.
    # Kosong untuk tes lain dan data lama yang hanya punya total.
    listening = models.PositiveSmallIntegerField(null=True, blank=True)
    reading = models.PositiveSmallIntegerField(null=True, blank=True)
    id_batch = models.ForeignKey(
        BatchImpor,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
    )
    sumber = models.CharField(max_length=10, choices=Sumber.choices)
    dibuat_pada = models.DateTimeField(auto_now_add=True)
    # Tanggal tes dilaksanakan (dipakai untuk Public Test, yang boleh
    # diambil mulai semester 5 tanpa batas akhir). Boleh kosong.
    tanggal_tes = models.DateField(null=True, blank=True)
    # Public Test cukup satu kali, jadi data baru selalu 1. Nilai 2 hanya
    # ada pada data lama (aturan tes ulang sebelumnya).
    percobaan = models.PositiveSmallIntegerField(default=1)
    # True untuk satu skor per (nim, kode_tes): nilai tertinggi dari semua
    # percobaan. Semua perhitungan memakai skor dengan dipakai=True.
    # Dijaga oleh flex.services.percobaan_service.refresh_dipakai().
    dipakai = models.BooleanField(default=True)

    class Meta:
        verbose_name_plural = 'Skor'
        constraints = [
            models.UniqueConstraint(
                fields=('nim', 'kode_tes', 'percobaan'),
                name='unique_skor_nim_kode_tes_percobaan',
            ),
        ]

    def __str__(self):
        return f'{self.nim_id} - {self.kode_tes_id}: {self.nilai}'


class PerubahanSkorImpor(models.Model):
    """Nilai lama yang ditimpa impor gabungan, untuk pembatalan batch.

    Skor yang diubah tetap milik batch asalnya; batch gabungan hanya
    mencatat nilai lama dan baru agar bisa dikembalikan saat dibatalkan.
    """

    id_perubahan = models.BigAutoField(primary_key=True)
    id_batch = models.ForeignKey(
        BatchImpor,
        on_delete=models.CASCADE,
        related_name='perubahan_skor',
    )
    # Kosong jika skornya sudah dihapus (mis. batch asalnya dibatalkan).
    id_skor = models.ForeignKey(
        Skor,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
    )
    nim = models.CharField(max_length=12)
    kode_tes = models.CharField(max_length=25)
    percobaan = models.PositiveSmallIntegerField(default=1)
    nilai_lama = models.DecimalField(max_digits=6, decimal_places=2)
    nilai_baru = models.DecimalField(max_digits=6, decimal_places=2)
    # Komponen Listening/Reading sebelum dan sesudah impor (kosong = tidak ada).
    listening_lama = models.PositiveSmallIntegerField(null=True, blank=True)
    reading_lama = models.PositiveSmallIntegerField(null=True, blank=True)
    listening_baru = models.PositiveSmallIntegerField(null=True, blank=True)
    reading_baru = models.PositiveSmallIntegerField(null=True, blank=True)
    dikembalikan = models.BooleanField(default=False)

    class Meta:
        verbose_name_plural = 'Perubahan Skor Impor'

    def __str__(self):
        return (
            f'{self.nim} {self.kode_tes}: '
            f'{self.nilai_lama} -> {self.nilai_baru}'
        )


class Dosen(models.Model):
    # NIDN atau NIP (8-20 digit), mana yang dimiliki dosen.
    nidn = models.CharField(max_length=20, primary_key=True)
    nama = models.CharField(max_length=100, db_index=True)
    kode_fakultas = models.ForeignKey(Fakultas, on_delete=models.PROTECT)
    # Homebase prodi; harus di fakultas yang sama. Kosong untuk dosen lama
    # yang belum dilengkapi (atau dosen tanpa prodi).
    kode_prodi = models.ForeignKey(
        Prodi,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='dosen',
    )

    class Meta:
        verbose_name_plural = 'Dosen'

    def __str__(self):
        return f'{self.nidn} - {self.nama}'


class SkorToefl(models.Model):
    """Skor TOEFL ITP dosen: tiga komponen dan skor final (310-677).

    Satu skor per dosen per tahun tes. Skor final dihitung dari komponen
    oleh flex.services.dosen_service.hitung_skor_final().
    """

    id_skor = models.BigAutoField(primary_key=True)
    nidn = models.ForeignKey(
        Dosen,
        on_delete=models.CASCADE,
        related_name='skor_toefl',
    )
    tahun = models.SmallIntegerField()
    listening = models.SmallIntegerField()
    structure = models.SmallIntegerField()
    reading = models.SmallIntegerField()
    skor_final = models.SmallIntegerField()
    id_batch = models.ForeignKey(
        BatchImpor,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
    )
    sumber = models.CharField(max_length=10, choices=Skor.Sumber.choices)
    dibuat_pada = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name_plural = 'Skor TOEFL Dosen'
        constraints = [
            models.UniqueConstraint(
                fields=('nidn', 'tahun'),
                name='unique_skor_toefl_nidn_tahun',
            ),
        ]

    def __str__(self):
        return f'{self.nidn_id} ({self.tahun}): {self.skor_final}'


class UnitKerja(models.Model):
    """Unit kerja tendik (biro, lembaga, unit layanan).

    Dibuat otomatis dari impor/input manual. kunci = nama dalam huruf kecil
    dengan spasi dirapikan, agar "Biro  akademik" dan "Biro Akademik" sama.
    """

    id_unit = models.AutoField(primary_key=True)
    nama = models.CharField(max_length=100)
    kunci = models.CharField(max_length=100, unique=True)

    class Meta:
        verbose_name_plural = 'Unit Kerja'

    def __str__(self):
        return self.nama


class Tendik(models.Model):
    # NIP pegawai (5-20 digit).
    nip = models.CharField(max_length=20, primary_key=True)
    nama = models.CharField(max_length=100, db_index=True)
    id_unit = models.ForeignKey(UnitKerja, on_delete=models.PROTECT)

    class Meta:
        verbose_name_plural = 'Tendik'

    def __str__(self):
        return f'{self.nip} - {self.nama}'


class SkorOfficeComm(models.Model):
    """Nilai akhir pelatihan Office Communication tendik (0-100).

    Satu nilai per tendik per tahun; remedial dicatat sebagai nilai tahun
    berikutnya. Kelulusan memakai nilai tertinggi.
    """

    id_skor = models.BigAutoField(primary_key=True)
    nip = models.ForeignKey(
        Tendik,
        on_delete=models.CASCADE,
        related_name='skor_office',
    )
    tahun = models.SmallIntegerField()
    nilai = models.DecimalField(max_digits=5, decimal_places=2)
    id_batch = models.ForeignKey(
        BatchImpor,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
    )
    sumber = models.CharField(max_length=10, choices=Skor.Sumber.choices)
    dibuat_pada = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name_plural = 'Skor Office Communication'
        constraints = [
            models.UniqueConstraint(
                fields=('nip', 'tahun'),
                name='unique_skor_office_nip_tahun',
            ),
        ]

    def __str__(self):
        return f'{self.nip_id} ({self.tahun}): {self.nilai}'


class AturanRekomendasi(models.Model):
    class Tujuan(models.TextChoices):
        KATEGORI = 'KATEGORI', 'Kategori'
        KELULUSAN_FLEX = 'KELULUSAN_FLEX', 'Kelulusan FLEX'
        KELULUSAN_FLEX_FAI = 'KELULUSAN_FLEX_FAI', 'Kelulusan FLEX FSIP'
        TOEFL_DOSEN = 'TOEFL_DOSEN', 'TOEFL Dosen'
        OFFICE_TENDIK = 'OFFICE_TENDIK', 'Office Communication Tendik'

    versi = models.AutoField(primary_key=True)
    tujuan = models.CharField(max_length=30, choices=Tujuan.choices)
    parameter = models.JSONField()
    # Aturan mahasiswa: berlaku untuk angkatan ini ke atas, sampai ada aturan
    # aktif lain dengan angkatan mulai lebih baru. Kosong untuk dosen/tendik.
    mulai_angkatan = models.PositiveSmallIntegerField(null=True, blank=True)
    berlaku_sejak = models.DateTimeField()
    dibuat_oleh = models.ForeignKey(Admin, on_delete=models.PROTECT)
    aktif = models.BooleanField(default=True)

    class Meta:
        verbose_name_plural = 'Aturan Rekomendasi'

    def __str__(self):
        return f'Versi {self.versi} - {self.tujuan}'


class HasilRekomendasi(models.Model):
    class Status(models.TextChoices):
        RECOMMENDED = 'RECOMMENDED', 'Recommended'
        NOT_RECOMMENDED = 'NOT_RECOMMENDED', 'Not Recommended'
        DATA_BELUM_LENGKAP = 'DATA_BELUM_LENGKAP', 'Data Belum Lengkap'

    id_hasil = models.BigAutoField(primary_key=True)
    nim = models.ForeignKey(Mahasiswa, on_delete=models.CASCADE)
    tujuan = models.CharField(max_length=30, default='KELULUSAN_FLEX')
    status = models.CharField(max_length=25, choices=Status.choices)
    kategori = models.CharField(max_length=30, null=True, blank=True)
    rincian = models.JSONField()
    versi = models.ForeignKey(AturanRekomendasi, on_delete=models.PROTECT)
    dihitung_pada = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name_plural = 'Hasil Rekomendasi'

    def __str__(self):
        return f'{self.nim_id} - {self.status}'


class LogAudit(models.Model):
    class Aksi(models.TextChoices):
        MASUK = 'MASUK', 'Masuk'
        GAGAL_MASUK = 'GAGAL_MASUK', 'Gagal Masuk'
        IMPOR = 'IMPOR', 'Impor'
        BATAL_BATCH = 'BATAL_BATCH', 'Batal Batch'
        UBAH_SKOR = 'UBAH_SKOR', 'Ubah Skor'
        UBAH_ATURAN = 'UBAH_ATURAN', 'Ubah Aturan'
        EKSPOR_PDF = 'EKSPOR_PDF', 'Ekspor PDF'

    id_log = models.BigAutoField(primary_key=True)
    id_admin = models.ForeignKey(
        Admin,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
    )
    aksi = models.CharField(max_length=20, choices=Aksi.choices)
    waktu = models.DateTimeField(auto_now_add=True)
    detail = models.TextField()

    class Meta:
        verbose_name_plural = 'Log Audit'

    def __str__(self):
        return f'{self.aksi} - {self.waktu:%Y-%m-%d %H:%M}'
