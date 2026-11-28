from slowapi import Limiter
from slowapi.util import get_remote_address

from app.config import get_settings

# Disable in tests via RATE_LIMIT_ENABLED=false (or `limiter.enabled = False`).
limiter = Limiter(key_func=get_remote_address, enabled=get_settings().rate_limit_enabled)
