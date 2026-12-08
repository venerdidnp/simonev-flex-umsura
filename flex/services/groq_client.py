import json
import os
from urllib import error, request


class GroqError(Exception):
    def __init__(self, message, status=None):
        super().__init__(message)
        self.message = message
        self.status = status


class GroqNotConfigured(GroqError):
    pass


def _timeout():
    raw = os.getenv('GROQ_TIMEOUT_SECONDS', '25')
    try:
        return max(5.0, float(raw))
    except (TypeError, ValueError):
        return 25.0

-
def chat_completion(messages, tools=None, model=None):
    api_key = os.getenv('GROQ_API_KEY', '').strip()
    if not api_key:
        raise GroqNotConfigured('GROQ_API_KEY belum diisi.')

    selected_model = (
        model
        or os.getenv('GROQ_MODEL', '').strip()
        or 'openai/gpt-oss-120b'
    )
    fallback_model = os.getenv('GROQ_FALLBACK_MODEL', '').strip()-
    payload = {
        'model': selected_model,
        'messages': messages,
        'temperature': 0.2,
        'max_completion_tokens': 900,
        'reasoning_effort': 'low',
    }
    if tools:
        payload['tools'] = tools
        payload['tool_choice'] = 'auto'
        payload['parallel_tool_calls'] = False

    base_url = (
        os.getenv('GROQ_BASE_URL', '').strip()
        or 'https://api.groq.com/openai/v1'
    ).rstrip('/')
    api_request = request.Request(
        f'{base_url}/chat/completions',
        data=json.dumps(payload, ensure_ascii=False).encode('utf-8'),
        headers={
            'Authorization': f'Bearer {api_key}',
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'User-Agent': 'FLEX-UMSURA/1.0',
        },
        method='POST',
    )

    try:
        with request.urlopen(api_request, timeout=_timeout()) as response:
            body = response.read().decode('utf-8')
    except error.HTTPError as exc:
        if (
            exc.code in (400, 404)
            and fallback_model
            and fallback_model != selected_model
        ):
            exc.close()
            return chat_completion(
                messages,
                tools=tools,
                model=fallback_model,
            )
        if exc.code == 429:
            message = 'Kuota layanan Groq sedang penuh.'
        elif exc.code in (401, 403):
            message = 'API key Groq tidak valid atau tidak memiliki akses.'
        elif exc.code == 404:
            message = 'Model Groq tidak ditemukan.'
        else:
            message = 'Layanan Groq menolak permintaan.'
        raise GroqError(message, exc.code) from exc
    except (error.URLError, TimeoutError) as exc:
        raise GroqError('Layanan Groq tidak dapat dihubungi.') from exc

    try:
        payload = json.loads(body)
    except ValueError as exc:
        raise GroqError('Respons Groq tidak valid.') from exc

    choices = payload.get('choices')
    if not isinstance(choices, list) or not choices:
        raise GroqError('Groq tidak mengembalikan jawaban.')
    message = choices[0].get('message')
    if not isinstance(message, dict):
        raise GroqError('Jawaban Groq tidak valid.')

    return {
        'message': message,
        'usage': payload.get('usage') or {},
        'model': payload.get('model') or selected_model,
    }
