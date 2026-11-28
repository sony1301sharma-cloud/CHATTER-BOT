from functools import lru_cache

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_JWT_SECRET = "change-me-to-64-random-chars"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "dev"
    app_version: str = "0.1.0"
    database_url: str = "postgresql+asyncpg://chatter:chatter@localhost:5432/chatter"
    jwt_secret: str = DEFAULT_JWT_SECRET
    access_token_minutes: int = 15
    refresh_token_days: int = 7
    google_api_key: str = ""
    gemini_chat_model: str = "gemini-3.8-flash"
    gemini_fallback_model: str = "gemini-3.5-flash-lite"
    gemini_embedding_model: str = "gemini-embedding-001"
    embedding_dim: int = 768
    cors_origins: str = "http://localhost:5173"
    upload_dir: str = "./storage/uploads"
    max_upload_mb: int = 20
    rag_top_k: int = 5
    rag_min_similarity: float = 0.35
    news_region: str = "IN"
    news_lang: str = "en"
    rate_limit_enabled: bool = True

    @model_validator(mode="after")
    def _require_real_secret(self) -> "Settings":
        if not self.is_dev and (self.jwt_secret == DEFAULT_JWT_SECRET or len(self.jwt_secret) < 32):
            raise ValueError(
                "JWT_SECRET must be set to a random value of at least 32 characters when "
                f"APP_ENV={self.app_env!r} (generate one with: openssl rand -hex 32)"
            )
        return self

    @property
    def is_dev(self) -> bool:
        return self.app_env in ("dev", "test")

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
