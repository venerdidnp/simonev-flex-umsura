"""
URL configuration for config project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/5.2/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.conf import settings
from django.urls import include, path, re_path

from config.views import serve_frontend

# Django admin (/admin/) sengaja tidak dipasang: aplikasi memakai akun
# Admin sendiri dengan penguncian login, sedangkan /admin/ tidak.
urlpatterns = [
    path('api/v1/', include('flex.api.urls')),
]

if not settings.DEBUG:
    urlpatterns += [
        re_path(r'^(?!api(?:/|$))(?P<path>.*)$', serve_frontend),
    ]
