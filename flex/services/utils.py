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


def semester_label(semester):
    return f'S{semester}'
