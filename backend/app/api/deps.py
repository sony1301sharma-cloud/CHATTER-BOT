from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import UnauthorizedError
from app.core.security import decode_access_token
from app.db import get_session
from app.models import User

_bearer = HTTPBearer(auto_error=False)

SessionDep = Annotated[AsyncSession, Depends(get_session)]


async def get_current_user(
    session: SessionDep,
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> User:
    if creds is None:
        raise UnauthorizedError("unauthorized", "Not authenticated")
    user_id = decode_access_token(creds.credentials)
    if user_id is None:
        raise UnauthorizedError("invalid_token", "Invalid or expired access token")
    user = await session.get(User, user_id)
    if user is None:
        raise UnauthorizedError("invalid_token", "Invalid or expired access token")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]
