from decimal import Decimal, InvalidOperation

from flex.services.errors import APIError


def to_decimal(value, detail='Nilai harus berupa angka.'):
    try:
        if isinstance(value, bool):
            raise InvalidOperation
        return Decimal(str(value).strip())
    except (InvalidOperation, TypeError, ValueError) as error:
        raise APIError(detail, 400) from error


def format_decimal(value):
    if value is None:
        return None
    if not isinstance(value, Decimal):
        value = Decimal(str(value))
    return str(value.quantize(Decimal('0.01')))


# Tes kelulusan (Public Test) disimpan sebagai semester 5 untuk urutan,
# tetapi tidak terikat semester, jadi labelnya bukan "S5".
SEMESTER_PUBLIC_TEST = 5
LABEL_PUBLIC_TEST = 'Public Test'


def semester_label(semester):
    if int(semester) == SEMESTER_PUBLIC_TEST:
        return LABEL_PUBLIC_TEST
    return f'S{semester}'


def nama_dengan_label(jenis_tes):
    """'Mapping S1', tetapi 'TOEIC Public Test' (tanpa label ganda)."""
    label = semester_label(jenis_tes.semester)
    if label.lower() in jenis_tes.nama.lower():
        return jenis_tes.nama
    return f'{jenis_tes.nama} {label}'
