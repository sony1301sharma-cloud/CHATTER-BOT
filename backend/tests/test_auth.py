from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select, update

from app.config import Settings
from app.core.limiter import limiter
from app.core.security import hash_refresh_token, verify_password
from app.db import SessionFactory
from app.models import RefreshToken

REG = {"email": "Alice@Example.com", "password": "password1", "display_name": "Alice"}


async def _register(client, **over):
    return await client.post("/api/auth/register", json={**REG, **over})


async def test_register_login_me(client):
    r = await _register(client)
    assert r.status_code == 201
    body = r.json()
    assert body["user"]["email"] == "alice@example.com"
    assert set(body["user"]) == {"id", "email", "display_name", "created_at"}
    cookie = r.headers["set-cookie"].lower()
    assert "chatter_refresh=" in cookie
    assert "httponly" in cookie
    assert "samesite=lax" in cookie
    assert "path=/api/auth" in cookie
    assert "secure" not in cookie  # test env is not prod

    r = await client.post(
        "/api/auth/login", json={"email": "alice@example.com", "password": "password1"}
    )
    assert r.status_code == 200
    token = r.json()["access_token"]

    r = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200
    assert r.json()["user"]["display_name"] == "Alice"


async def test_register_validation_and_duplicates(client):
    r = await _register(client, password="short1")
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "validation_error"
    assert "password" in err["fields"]

    assert (await _register(client, password="onlyletters")).status_code == 422
    assert (await _register(client, password="12345678")).status_code == 422
    assert (await _register(client, email="not-an-email")).status_code == 422

    assert (await _register(client)).status_code == 201
    dup = await _register(client, email="alice@example.com")
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "email_taken"


async def test_wrong_password_and_unknown_email_same_error(client):
    await _register(client)
    bad_pw = await client.post(
        "/api/auth/login", json={"email": "alice@example.com", "password": "nope-nope1"}
    )
    unknown = await client.post(
        "/api/auth/login", json={"email": "ghost@example.com", "password": "password1"}
    )
    assert bad_pw.status_code == unknown.status_code == 401
    assert bad_pw.json() == unknown.json()
    assert bad_pw.json()["error"]["code"] == "invalid_credentials"


async def test_me_requires_valid_token(client):
    assert (await client.get("/api/auth/me")).status_code == 401
    r = await client.get("/api/auth/me", headers={"Authorization": "Bearer garbage"})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "invalid_token"


async def test_refresh_rotation(client):
    r = await _register(client)
    old = client.cookies.get("chatter_refresh")
    assert old

    r = await client.post("/api/auth/refresh")
    assert r.status_code == 200
    assert r.json()["access_token"]
    new = client.cookies.get("chatter_refresh")
    assert new and new != old

    async with SessionFactory() as s:
        rows = (await s.scalars(select(RefreshToken))).all()
    assert len(rows) == 2
    assert sum(1 for x in rows if x.revoked_at is not None) == 1
    assert all(len(x.token_hash) == 64 and x.token_hash not in (old, new) for x in rows)


async def test_refresh_without_cookie(client):
    r = await client.post("/api/auth/refresh")
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "invalid_refresh_token"


async def test_reuse_of_revoked_refresh_token_revokes_all(client):
    await _register(client)
    old = client.cookies.get("chatter_refresh")
    assert (await client.post("/api/auth/refresh")).status_code == 200
    newest = client.cookies.get("chatter_refresh")

    # Rotated long ago (outside the 10 s grace window), so this is a genuine replay.
    async with SessionFactory() as s:
        await s.execute(
            update(RefreshToken)
            .where(RefreshToken.token_hash == hash_refresh_token(old))
            .values(revoked_at=datetime.now(UTC) - timedelta(seconds=60))
        )
        await s.commit()

    # Replay the already-rotated token (attacker scenario).
    client.cookies.clear()
    r = await client.post("/api/auth/refresh", headers={"Cookie": f"chatter_refresh={old}"})
    assert r.status_code == 401

    async with SessionFactory() as s:
        rows = (await s.scalars(select(RefreshToken))).all()
    assert rows and all(x.revoked_at is not None for x in rows)

    # The legitimately issued newest token is now dead as well.
    r = await client.post("/api/auth/refresh", headers={"Cookie": f"chatter_refresh={newest}"})
    assert r.status_code == 401


async def test_concurrent_refresh_does_not_log_user_out(client):
    await _register(client)
    old = client.cookies.get("chatter_refresh")
    assert (await client.post("/api/auth/refresh")).status_code == 200
    newest = client.cookies.get("chatter_refresh")

    # The losing request of a race presents the just-rotated token: 401, family untouched.
    client.cookies.clear()
    r = await client.post("/api/auth/refresh", headers={"Cookie": f"chatter_refresh={old}"})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "invalid_refresh_token"
    async with SessionFactory() as s:
        live = [x for x in (await s.scalars(select(RefreshToken))).all() if x.revoked_at is None]
    assert len(live) == 1

    r = await client.post("/api/auth/refresh", headers={"Cookie": f"chatter_refresh={newest}"})
    assert r.status_code == 200


async def test_refresh_failure_clears_cookie(client):
    r = await client.post("/api/auth/refresh", headers={"Cookie": "chatter_refresh=bogus"})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "invalid_refresh_token"
    set_cookie = r.headers["set-cookie"].lower()
    assert "chatter_refresh=" in set_cookie and (
        "max-age=0" in set_cookie or "expires=" in set_cookie
    )
    assert "path=/api/auth" in set_cookie


async def test_overlong_password_is_validation_error_not_500(client):
    for pw in ("a1" * 40, "é" * 40 + "1"):  # both over 72 bytes
        r = await _register(client, password=pw)
        assert r.status_code == 422, r.text
        err = r.json()["error"]
        assert err["code"] == "validation_error" and "password" in err["fields"]
    # 72 bytes exactly is accepted and can log in
    ok = "a1" * 36
    assert (await _register(client, password=ok)).status_code == 201
    r = await client.post("/api/auth/login", json={"email": "alice@example.com", "password": ok})
    assert r.status_code == 200


async def test_login_with_overlong_password_is_invalid_credentials(client):
    await _register(client)
    r = await client.post(
        "/api/auth/login", json={"email": "alice@example.com", "password": "a1" * 50}
    )
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "invalid_credentials"
    assert verify_password("a1" * 50, "$2b$12$" + "x" * 53) is False


def test_prod_rejects_weak_jwt_secret():
    for secret in ("change-me-to-64-random-chars", "short"):
        with pytest.raises(ValueError, match="JWT_SECRET"):
            Settings(_env_file=None, app_env="prod", jwt_secret=secret)
    assert Settings(_env_file=None, app_env="prod", jwt_secret="x" * 32).jwt_secret == "x" * 32
    Settings(_env_file=None, app_env="dev", jwt_secret="short")  # dev/test stay permissive


async def test_logout_revokes_and_clears_cookie(client):
    await _register(client)
    token = client.cookies.get("chatter_refresh")
    r = await client.post("/api/auth/logout")
    assert r.status_code == 204
    assert "chatter_refresh" in r.headers["set-cookie"]
    assert client.cookies.get("chatter_refresh") is None

    r = await client.post("/api/auth/refresh", headers={"Cookie": f"chatter_refresh={token}"})
    assert r.status_code == 401

    # Logout without cookie is a harmless no-op.
    assert (await client.post("/api/auth/logout")).status_code == 204


async def test_login_rate_limited(client):
    limiter.enabled = True
    limiter.reset()
    try:
        codes = []
        for _ in range(6):
            r = await client.post(
                "/api/auth/login", json={"email": "x@example.com", "password": "password1"}
            )
            codes.append(r.status_code)
        assert codes[:5] == [401] * 5
        assert codes[5] == 429
        assert r.json()["error"]["code"] == "rate_limited"
        assert int(r.headers["retry-after"]) >= 1
    finally:
        limiter.enabled = False
        limiter.reset()


async def test_500_is_json_with_cors_headers(app):
    from httpx import ASGITransport, AsyncClient

    from app.config import get_settings
    from app.main import create_app

    boom_app = create_app()

    @boom_app.get("/api/_boom")
    async def _boom() -> None:
        raise RuntimeError("kaboom")

    origin = get_settings().cors_origin_list[0]
    async with AsyncClient(transport=ASGITransport(app=boom_app), base_url="http://test") as c:
        r = await c.get("/api/_boom", headers={"Origin": origin})
    assert r.status_code == 500
    assert r.json() == {"error": {"code": "internal_error", "message": "Something went wrong"}}
    assert r.headers["access-control-allow-origin"] == origin
    assert "kaboom" not in r.text


async def test_health_and_error_format(client):
    r = await client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok" and body["db"] == "ok"
    assert {"version", "model"} <= set(body)

    r = await client.get("/api/nope")
    assert r.status_code == 404
    assert r.json() == {"error": {"code": "not_found", "message": "Resource not found"}}
    assert r.headers["x-request-id"]
