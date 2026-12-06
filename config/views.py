from pathlib import Path

from django.conf import settings
from django.http import Http404
from django.views.generic import TemplateView
from django.views.static import serve


def serve_frontend(request, path='index.html'):
    dist_dir = Path(settings.FRONTEND_DIST_DIR).resolve()
    requested_path = (dist_dir / path).resolve()

    try:
        requested_path.relative_to(dist_dir)
    except ValueError as error:
        raise Http404 from error

    if path and requested_path.is_file():
        return serve(request, path, document_root=dist_dir)

    if requested_path.suffix:
        raise Http404

    return TemplateView.as_view(template_name='index.html')(request)
