import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("chatter.errors")


class AppError(Exception):
    """Raise from services/routers; rendered as {"error": {"code", "message"}}."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        fields: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.fields = fields


class FileTooLargeError(StarletteHTTPException):
    """Raised from the upload guard while the body is still streaming (413 file_too_large).

    Subclasses HTTPException so FastAPI's body parsing re-raises it unchanged.
    """

    def __init__(self, message: str) -> None:
        super().__init__(413, message)


class NotFoundError(AppError):
    def __init__(self, message: str = "Resource not found") -> None:
        super().__init__(404, "not_found", message)


class UnauthorizedError(AppError):
    def __init__(self, code: str = "unauthorized", message: str = "Not authenticated") -> None:
        super().__init__(401, code, message)


class ConflictError(AppError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(409, code, message)


def error_body(code: str, message: str, **extra: Any) -> dict[str, Any]:
    return {"error": {"code": code, "message": message, **extra}}


_HTTP_CODES = {
    400: "bad_request",
    401: "unauthorized",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    409: "conflict",
    413: "payload_too_large",
    429: "rate_limited",
}


def internal_error_response() -> JSONResponse:
    return JSONResponse(error_body("internal_error", "Something went wrong"), status_code=500)


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(_: Request, exc: AppError) -> JSONResponse:
        extra = {"fields": exc.fields} if exc.fields else {}
        return JSONResponse(error_body(exc.code, exc.message, **extra), status_code=exc.status_code)

    @app.exception_handler(FileTooLargeError)
    async def _file_too_large(_: Request, exc: FileTooLargeError) -> JSONResponse:
        return JSONResponse(error_body("file_too_large", str(exc.detail)), status_code=413)

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = _HTTP_CODES.get(exc.status_code, "http_error")
        message = "Resource not found" if exc.status_code == 404 else str(exc.detail)
        return JSONResponse(
            error_body(code, message), status_code=exc.status_code, headers=exc.headers
        )

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        fields: dict[str, str] = {}
        for err in exc.errors():
            loc = [str(p) for p in err["loc"] if p not in ("body", "query", "path")]
            fields[".".join(loc) or "_"] = err["msg"]
        return JSONResponse(
            error_body("validation_error", "Request validation failed", fields=fields),
            status_code=422,
        )

    @app.exception_handler(RateLimitExceeded)
    async def _rate_limited(_: Request, exc: RateLimitExceeded) -> JSONResponse:
        try:
            retry_after = max(1, int(exc.limit.limit.get_expiry()))
        except Exception:
            retry_after = 60
        return JSONResponse(
            error_body("rate_limited", "Too many requests, slow down"),
            status_code=429,
            headers={"Retry-After": str(retry_after)},
        )

    @app.exception_handler(Exception)
    async def _internal_error(_: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error", exc_info=exc)
        return internal_error_response()
