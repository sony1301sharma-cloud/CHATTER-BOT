from pathlib import Path
from types import SimpleNamespace

import pytest

from app.services.citations import SourceRegistry
from app.tools import news

FIXTURE = (Path(__file__).parent / "fixtures" / "news.xml").read_text("utf-8")


@pytest.fixture(autouse=True)
def _clear_cache():
    news._cache.clear()


def test_feed_urls():
    assert "rss/search?q=ISRO%20launch&hl=en-IN&gl=IN&ceid=IN:en" in news.build_feed_url(
        "ISRO launch"
    )
    assert news.build_feed_url("") == "https://news.google.com/rss?hl=en-IN&gl=IN&ceid=IN:en"


def test_parse_feed_strips_source_suffix():
    items = news.parse_feed(FIXTURE)
    assert items[0]["title"] == "ISRO launches new satellite"
    assert items[0]["source"] == "The Hindu"
    assert items[0]["published_at"].startswith("2026-11-27T08:30:00")
    assert items[1]["title"] == "Gaganyaan test flight scheduled"
    assert items[1]["source"] == "NDTV - Latest"
    assert items[2]["published_at"] is None


async def test_tool_registers_sources_and_caches(monkeypatch):
    calls = []

    async def fake_download(url: str) -> str:
        calls.append(url)
        return FIXTURE

    monkeypatch.setattr(news, "_download", fake_download)
    reg = SourceRegistry()
    tool = news.make_news_tool(reg)
    out = await tool.ainvoke({"query": "ISRO", "max_results": 2})
    lines = out.splitlines()
    assert lines[0].startswith("[1] ISRO launches new satellite — The Hindu, 27 Nov 2026")
    assert len(lines) == 2
    assert reg.sources[1]["type"] == "web" and reg.sources[1]["url"] == "https://news.example.com/a"
    assert reg.last_tool_info == {"summary": "2 headlines", "source_count": 2}
    await tool.ainvoke({"query": "ISRO", "max_results": 2})
    assert len(calls) == 1  # cached


async def test_cache_is_capped_and_purges_expired(monkeypatch):
    async def fake_download(url):
        return "<rss><channel></channel></rss>"

    monkeypatch.setattr(news, "_download", fake_download)
    clock = [1000.0]
    monkeypatch.setattr(news, "time", SimpleNamespace(monotonic=lambda: clock[0]))
    for i in range(news.CACHE_MAX + 20):
        clock[0] += 0.001
        await news.fetch_news(f"topic {i}")
    assert len(news._cache) == news.CACHE_MAX
    clock[0] += news.CACHE_TTL + 1  # everything is now stale
    await news.fetch_news("fresh")
    assert len(news._cache) == 1


async def test_tool_handles_network_failure(monkeypatch):
    async def boom(url: str) -> str:
        raise RuntimeError("down")

    monkeypatch.setattr(news, "_download", boom)
    out = await news.make_news_tool(SourceRegistry()).ainvoke({"query": "x"})
    assert out.startswith("NEWS_UNAVAILABLE")
