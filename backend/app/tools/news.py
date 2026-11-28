"""get_news tool: Google News RSS via httpx + feedparser, cached 5 minutes per query."""

import logging
import time
from calendar import timegm
from datetime import UTC, datetime
from typing import Any
from urllib.parse import quote

import feedparser
import httpx
from langchain_core.tools import StructuredTool
from pydantic import BaseModel, Field

from app.config import get_settings
from app.services.citations import SourceRegistry

logger = logging.getLogger("chatter.news")

CACHE_TTL = 300.0
CACHE_MAX = 256
_cache: dict[str, tuple[float, list[dict[str, Any]]]] = {}


def build_feed_url(query: str) -> str:
    s = get_settings()
    region, lang = s.news_region, s.news_lang
    params = f"hl={lang}-{region}&gl={region}&ceid={region}:{lang}"
    q = (query or "").strip()
    if not q or q.lower() in {"top news", "top stories", "news", "latest news", "headlines"}:
        return f"https://news.google.com/rss?{params}"
    return f"https://news.google.com/rss/search?q={quote(q)}&{params}"


async def _download(url: str) -> str:
    """Network edge; monkeypatched in tests."""
    async with httpx.AsyncClient(timeout=10, follow_redirects=True) as client:
        resp = await client.get(url, headers={"User-Agent": "Chatter/0.1"})
        resp.raise_for_status()
        return resp.text


def parse_feed(xml: str) -> list[dict[str, Any]]:
    parsed = feedparser.parse(xml)
    items: list[dict[str, Any]] = []
    for entry in parsed.entries:
        title = (entry.get("title") or "").strip()
        link = entry.get("link") or ""
        if not title or not link:
            continue
        src = entry.get("source")
        source = (src.get("title") if src else None) or None
        if source and title.endswith(f" - {source}"):
            title = title[: -len(f" - {source}")].rstrip()
        elif " - " in title:
            head, tail = title.rsplit(" - ", 1)
            title, source = head.rstrip(), source or tail.strip()
        published = None
        if entry.get("published_parsed"):
            published = datetime.fromtimestamp(timegm(entry.published_parsed), UTC).isoformat()
        items.append({"title": title, "source": source, "url": link, "published_at": published})
    return items


async def fetch_news(query: str) -> list[dict[str, Any]]:
    url = build_feed_url(query)
    now = time.monotonic()
    hit = _cache.get(url)
    if hit and now - hit[0] < CACHE_TTL:
        return hit[1]
    items = parse_feed(await _download(url))
    for key in [k for k, (ts, _) in _cache.items() if now - ts >= CACHE_TTL]:
        del _cache[key]
    while len(_cache) >= CACHE_MAX:
        del _cache[min(_cache, key=lambda k: _cache[k][0])]
    _cache[url] = (now, items)
    return items


def _fmt_date(iso: str | None) -> str:
    return datetime.fromisoformat(iso).strftime("%d %b %Y") if iso else "date unknown"


class NewsArgs(BaseModel):
    query: str = Field(description="Search topic, e.g. 'ISRO launch'. Empty for top headlines.")
    max_results: int = Field(default=6, ge=1, le=10, description="Number of headlines")


def make_news_tool(registry: SourceRegistry) -> StructuredTool:
    async def get_news(query: str, max_results: int = 6) -> str:
        try:
            items = (await fetch_news(query))[:max_results]
        except Exception as exc:
            logger.warning("news_fetch_failed error=%s", type(exc).__name__)
            registry.last_tool_info = {"summary": "news unavailable", "source_count": 0}
            return "NEWS_UNAVAILABLE: Could not fetch news right now. Tell the user to try later."
        if not items:
            registry.last_tool_info = {"summary": "0 headlines", "source_count": 0}
            return "NO_RESULTS: No news headlines were found for this query."
        lines = []
        for it in items:
            n = registry.add_web(
                title=it["title"],
                url=it["url"],
                source=it["source"],
                published_at=it["published_at"],
            )
            lines.append(
                f"[{n}] {it['title']} — {it['source'] or 'unknown source'}, "
                f"{_fmt_date(it['published_at'])}"
            )
        registry.last_tool_info = {
            "summary": f"{len(items)} headline{'s' if len(items) != 1 else ''}",
            "source_count": len(items),
        }
        return "\n".join(lines)

    return StructuredTool.from_function(
        coroutine=get_news,
        name="get_news",
        description=(
            "Get the latest news headlines from Google News. Use for current events, "
            "recent news, or anything time-sensitive."
        ),
        args_schema=NewsArgs,
    )
