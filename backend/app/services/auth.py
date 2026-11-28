import asyncio
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.errors import AppError, ConflictError, UnauthorizedError
from app.core.security import (
    create_access_token,
    hash_password,
    hash_refresh_token,
    new_refresh_token,
    verify_password,
)
from app.models import RefreshToken, User

# Burns equal CPU time when the email is unknown (no user enumeration by timing).
ROTATION_GRACE = timedelta(seconds=10)
_DUMMY_HASH = hash_password("dummy-password-1")


def _invalid_credentials() -> AppError:
    return UnauthorizedError("invalid_credentials", "Invalid email or password")


async def _issue_refresh_token(
    session: AsyncSession, user_id: uuid.UUID, user_agent: str | None
) -> str:
    raw = new_refresh_token()
    session.add(
        RefreshToken(
            user_id=user_id,
            token_hash=hash_refresh_token(raw),
            expires_at=datetime.now(UTC) + timedelta(days=get_settings().refresh_token_days),
            user_agent=(user_agent or "")[:500] or None,
        )
    )
    await session.flush()
    return raw


async def register(
    session: AsyncSession, email: str, password: str, display_name: str, user_agent: str | None
) -> tuple[User, str, str]:
    """Returns (user, access_token, raw_refresh_token)."""
    email = email.strip().lower()
    exists = await session.scalar(select(User.id).where(User.email == email))
    if exists:
        raise ConflictError("email_taken", "An account with this email already exists")
    user = User(
        email=email,
        password_hash=await asyncio.to_thread(hash_password, password),
        display_name=display_name,
        last_login_at=datetime.now(UTC),
    )
    session.add(user)
    try:
        await session.flush()
    except IntegrityError as exc:
        raise ConflictError("email_taken", "An account with this email already exists") from exc
    await session.refresh(user)
    refresh_token = await _issue_refresh_token(session, user.id, user_agent)
    return user, create_access_token(user.id), refresh_token


async def login(
    session: AsyncSession, email: str, password: str, user_agent: str | None
) -> tuple[User, str, str]:
    user = await session.scalar(select(User).where(User.email == email.strip().lower()))
    if user is None:
        await asyncio.to_thread(verify_password, password, _DUMMY_HASH)
        raise _invalid_credentials()
    if not await asyncio.to_thread(verify_password, password, user.password_hash):
        raise _invalid_credentials()
    user.last_login_at = datetime.now(UTC)
    refresh_token = await _issue_refresh_token(session, user.id, user_agent)
    return user, create_access_token(user.id), refresh_token


async def _revoke_all(session: AsyncSession, user_id: uuid.UUID) -> None:
    await session.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=datetime.now(UTC))
    )


async def refresh(
    session: AsyncSession, raw_token: str | None, user_agent: str | None
) -> tuple[User, str, str]:
    """Rotate a refresh token. Reuse of a revoked token revokes the user's whole token family."""
    invalid = UnauthorizedError("invalid_refresh_token", "Invalid or expired refresh token")
    if not raw_token:
        raise invalid
    row = await session.scalar(
        select(RefreshToken)
        .where(RefreshToken.token_hash == hash_refresh_token(raw_token))
        .with_for_update()
    )
    if row is None:
        raise invalid
    if row.revoked_at is not None:
        if datetime.now(UTC) - row.revoked_at < ROTATION_GRACE:
            # Just rotated: a concurrent refresh (second tab) lost the race. Not a theft signal.
            raise invalid
        await _revoke_all(session, row.user_id)
        await session.commit()  # persist revocation even though we raise (get_session rolls back)
        raise invalid
    if row.expires_at <= datetime.now(UTC):
        raise invalid
    user = await session.get(User, row.user_id)
    if user is None:
        raise invalid
    row.revoked_at = datetime.now(UTC)
    new_raw = await _issue_refresh_token(session, user.id, user_agent)
    return user, create_access_token(user.id), new_raw


async def logout(session: AsyncSession, raw_token: str | None) -> None:
    if not raw_token:
        return
    await session.execute(
        update(RefreshToken)
        .where(
            RefreshToken.token_hash == hash_refresh_token(raw_token),
            RefreshToken.revoked_at.is_(None),
        )
        .values(revoked_at=datetime.now(UTC))
    )
