from fastapi import APIRouter, Cookie, Request, Response
from fastapi.responses import JSONResponse

from app.api.deps import CurrentUser, SessionDep
from app.config import get_settings
from app.core.errors import AppError, error_body
from app.core.limiter import limiter
from app.schemas.auth import AuthResponse, LoginRequest, MeResponse, RegisterRequest, UserOut
from app.services import auth as auth_service

router = APIRouter(prefix="/auth", tags=["auth"])

COOKIE_NAME = "chatter_refresh"
COOKIE_PATH = "/api/auth"


def _set_refresh_cookie(response: Response, token: str) -> None:
    s = get_settings()
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=s.refresh_token_days * 86400,
        httponly=True,
        samesite="lax",
        secure=not s.is_dev,
        path=COOKIE_PATH,
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        COOKIE_NAME,
        path=COOKIE_PATH,
        httponly=True,
        samesite="lax",
        secure=not get_settings().is_dev,
    )


@router.post("/register", status_code=201, response_model=AuthResponse)
@limiter.limit("5/minute")
async def register(
    request: Request, response: Response, body: RegisterRequest, session: SessionDep
) -> AuthResponse:
    user, access, refresh_token = await auth_service.register(
        session,
        body.email,
        body.password,
        body.display_name,
        request.headers.get("user-agent"),
    )
    _set_refresh_cookie(response, refresh_token)
    return AuthResponse(access_token=access, user=UserOut.model_validate(user))


@router.post("/login", response_model=AuthResponse)
@limiter.limit("5/minute")
async def login(
    request: Request, response: Response, body: LoginRequest, session: SessionDep
) -> AuthResponse:
    user, access, refresh_token = await auth_service.login(
        session, body.email, body.password, request.headers.get("user-agent")
    )
    _set_refresh_cookie(response, refresh_token)
    return AuthResponse(access_token=access, user=UserOut.model_validate(user))


@router.post("/refresh", response_model=AuthResponse)
async def refresh(
    request: Request,
    response: Response,
    session: SessionDep,
    chatter_refresh: str | None = Cookie(default=None),
) -> AuthResponse | JSONResponse:
    try:
        user, access, new_refresh = await auth_service.refresh(
            session, chatter_refresh, request.headers.get("user-agent")
        )
    except AppError as exc:
        if exc.code != "invalid_refresh_token":
            raise
        resp = JSONResponse(error_body(exc.code, exc.message), status_code=exc.status_code)
        _clear_refresh_cookie(resp)
        return resp
    _set_refresh_cookie(response, new_refresh)
    return AuthResponse(access_token=access, user=UserOut.model_validate(user))


@router.post("/logout", status_code=204)
async def logout(
    session: SessionDep,
    chatter_refresh: str | None = Cookie(default=None),
) -> Response:
    await auth_service.logout(session, chatter_refresh)
    resp = Response(status_code=204)
    _clear_refresh_cookie(resp)
    return resp


@router.get("/me", response_model=MeResponse)
async def me(user: CurrentUser) -> MeResponse:
    return MeResponse(user=UserOut.model_validate(user))
