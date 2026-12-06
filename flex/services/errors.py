class APIError(Exception):
    def __init__(self, detail, status_code=400, extra=None):
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code
        self.extra = extra or {}
