from flex.api.common import api_view, json_response
from flex.services.audit_logger import list_audit


@api_view('GET')
def audit_list(request):
    return json_response(list_audit(request.GET))
