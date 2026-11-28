"""Pure-ASGI middlewares: upload guard (auth + size before the body is spooled) and 500 catcher."""

import logging

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.config import get_settings
from app.core.errors import FileTooLargeError, error_body, internal_error_response
from app.core.security import decode_access_token

logger = logging.getLogger("chatter.middleware")

UPLOAD_PATH = "/api/documents"
SLACK_BYTES = 1024 * 1024  # multipart overhead allowance on top of MAX_UPLOAD_MB


def _too_large_message() -> str:
    return f"File exceeds the {get_settings().max_upload_mb} MB upload limit"


def _bearer_token(scope: Scope) -> str | None:
    for name, value in scope.get("headers", []):
        if name == b"authorization":
            scheme, _, token = value.decode("latin-1").partition(" ")
            if scheme.lower() == "bearer" and token.strip():
                return token.strip()
            return None
    return None


class UploadGuardMiddleware:
    """For `POST /api/documents`: reject unauthenticated / oversized bodies before reading them.

    FastAPI spools the whole multipart body before the handler (and auth) run, so this must sit
    in front of it. Responses pass through the outer CORS middleware like any other.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            scope["type"] != "http"
            or scope["method"] != "POST"
            or scope["path"].rstrip("/") != UPLOAD_PATH
        ):
            await self.app(scope, receive, send)
            return

        token = _bearer_token(scope)
        if token is None:
            await self._reject(scope, receive, send, 401, "unauthorized", "Not authenticated")
            return
        if decode_access_token(token) is None:
            await self._reject(
                scope, receive, send, 401, "invalid_token", "Invalid or expired access token"
            )
            return

        max_bytes = get_settings().max_upload_mb * 1024 * 1024 + SLACK_BYTES
        for name, value in scope.get("headers", []):
            if name == b"content-length":
                declared = value.decode("latin-1").strip()
                if declared.isdigit() and int(declared) > max_bytes:
                    await self._reject(
                        scope, receive, send, 413, "file_too_large", _too_large_message()
                    )
                    return

        received = 0

        async def counting_receive() -> Message:
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > max_bytes:
                    raise FileTooLargeError(_too_large_message())
            return message

        await self.app(scope, counting_receive, send)

    @staticmethod
    async def _reject(
        scope: Scope, receive: Receive, send: Send, status: int, code: str, message: str
    ) -> None:
        response = JSONResponse(error_body(code, message), status_code=status)
        await response(scope, receive, send)


class CatchAllMiddleware:
    """Turns unhandled exceptions into the uniform `internal_error` JSON *inside* CORS.

    Starlette's ServerErrorMiddleware sits outside user middleware, so its 500s miss CORS headers.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False

        async def tracking_send(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, receive, tracking_send)
        except Exception as exc:
            if started:
                raise
            logger.exception("Unhandled error", exc_info=exc)
            await internal_error_response()(scope, receive, send)
