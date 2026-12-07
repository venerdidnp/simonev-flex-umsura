from datetime import datetime, time
from math import ceil

from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime

from flex.models import LogAudit
from flex.services.errors import APIError


def log_action(admin, aksi, detail):
    return LogAudit.objects.create(
        id_admin=admin,
        aksi=aksi,
        detail=detail,
    )


def serialize_log(log):
    return {
        'id_log': log.id_log,
        'aksi': log.aksi,
        'waktu': log.waktu.isoformat(),
        'detail': log.detail,
        'admin': (
            {
                'id_admin': log.id_admin_id,
                'username': log.id_admin.username,
            }
            if log.id_admin_id
            else None
        ),
    }


def _filter_date_range(queryset, dari, sampai):
    if dari:
        parsed_date = parse_date(dari)
        if parsed_date:
            queryset = queryset.filter(waktu__date__gte=parsed_date)
        else:
            parsed_datetime = parse_datetime(dari)
            if parsed_datetime is None:
                raise APIError('Format tanggal "dari" tidak valid.', 400)
            if timezone.is_naive(parsed_datetime):
                parsed_datetime = timezone.make_aware(parsed_datetime)
            queryset = queryset.filter(waktu__gte=parsed_datetime)

    if sampai:
        parsed_date = parse_date(sampai)
        if parsed_date:
            parsed_datetime = timezone.make_aware(
                datetime.combine(parsed_date, time.max),
            )
            queryset = queryset.filter(waktu__lte=parsed_datetime)
        else:
            parsed_datetime = parse_datetime(sampai)
            if parsed_datetime is None:
                raise APIError('Format tanggal "sampai" tidak valid.', 400)
            if timezone.is_naive(parsed_datetime):
                parsed_datetime = timezone.make_aware(parsed_datetime)
            queryset = queryset.filter(waktu__lte=parsed_datetime)

    return queryset


def audit_queryset(filters):
    queryset = LogAudit.objects.select_related('id_admin').order_by('-waktu')

    aksi = (filters.get('aksi') or '').strip()
    if aksi:
        queryset = queryset.filter(aksi=aksi)

    keyword = (filters.get('q') or '').strip()
    if keyword:
        queryset = queryset.filter(
            Q(detail__icontains=keyword)
            | Q(id_admin__username__icontains=keyword),
        )

    return _filter_date_range(
        queryset,
        (filters.get('dari') or '').strip(),
        (filters.get('sampai') or '').strip(),
    )


def list_audit(filters):
    queryset = audit_queryset(filters)

    try:
        page = max(1, int(filters.get('page') or 1))
    except (TypeError, ValueError) as error:
        raise APIError('Parameter "page" tidak valid.', 400) from error

    try:
        page_size = int(filters.get('page_size') or 20)
    except (TypeError, ValueError) as error:
        raise APIError('Parameter "page_size" tidak valid.', 400) from error
    page_size = min(max(page_size, 1), 100)

    total = queryset.count()
    start = (page - 1) * page_size
    logs = queryset[start:start + page_size]

    return {
        'count': total,
        'page': page,
        'page_size': page_size,
        'total_pages': ceil(total / page_size) if total else 0,
        'results': [serialize_log(log) for log in logs],
    }
