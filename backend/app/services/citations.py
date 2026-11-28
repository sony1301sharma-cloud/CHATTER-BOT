"""Per-turn source registry: numbers sources 1..N across tool calls, then finalizes citations."""

import re
from collections.abc import Callable
from typing import Any

# `[1]`, `[1, 2]`, `[1-3]`; not directly after an identifier char (`a[1]` is code, not a citation)
_MARKER = re.compile(r"(?<!\w)\[(\d+(?:\s*[,\-\u2013]\s*\d+)*)\]")
_CODE = re.compile(r"```.*?(?:```|\Z)|`[^`\n]+`", re.DOTALL)
MAX_RANGE = 20
SNIPPET_LEN = 300


def _snippet(text: str | None) -> str:
    return " ".join((text or "").split())[:SNIPPET_LEN]


class SourceRegistry:
    def __init__(self) -> None:
        self.sources: dict[int, dict[str, Any]] = {}
        self._keys: dict[str, int] = {}
        self.last_tool_info: dict[str, Any] | None = None  # set by tools, read for tool_end

    def _add(self, key: str, data: dict[str, Any]) -> int:
        if key in self._keys:
            return self._keys[key]
        n = len(self.sources) + 1
        self.sources[n] = {"n": n, **data}
        self._keys[key] = n
        return n

    def add_document(
        self,
        *,
        chunk_id: str,
        document_id: str,
        filename: str,
        page: int | None,
        content: str,
    ) -> int:
        return self._add(
            f"chunk:{chunk_id}",
            {
                "type": "document",
                "document_id": str(document_id),
                "chunk_id": str(chunk_id),
                "filename": filename,
                "page": page,
                "snippet": _snippet(content),
                "title": None,
                "url": None,
                "source": None,
                "published_at": None,
            },
        )

    def add_web(
        self,
        *,
        title: str,
        url: str,
        source: str | None,
        published_at: str | None,
        snippet: str | None = None,
    ) -> int:
        return self._add(
            f"web:{url}",
            {
                "type": "web",
                "document_id": None,
                "chunk_id": None,
                "filename": None,
                "page": None,
                "snippet": _snippet(snippet or title),
                "title": title,
                "url": url,
                "source": source,
                "published_at": published_at,
            },
        )

    def finalize(self, text: str) -> tuple[str, list[dict[str, Any]]]:
        """Keep only cited sources, renumber by first appearance, rewrite markers in the text.

        Handles `[n]`, `[1, 2]` and `[1-3]` (expanded to adjacent `[a][b]` markers). Markers inside
        code are left alone; markers whose number was never registered are removed.
        """
        mapping: dict[int, int] = {}
        for _, _, nums in _markers(text):
            for old in nums:
                if old in self.sources and old not in mapping:
                    mapping[old] = len(mapping) + 1

        def _sub(nums: list[int]) -> str:
            new = list(dict.fromkeys(mapping[n] for n in nums if n in mapping))
            return "".join(f"[{n}]" for n in new)

        items = [{**self.sources[old], "n": new} for old, new in mapping.items()]
        return _rewrite(text, _sub), items


def strip_markers(text: str) -> str:
    """Remove every citation marker (outside code), e.g. from past answers fed back to the model."""
    return _rewrite(text, lambda _: "")


def _markers(text: str) -> list[tuple[int, int, list[int]]]:
    """(start, end, numbers) of each citation marker outside code spans."""
    code = [m.span() for m in _CODE.finditer(text)]
    out: list[tuple[int, int, list[int]]] = []
    for m in _MARKER.finditer(text):
        if any(a <= m.start() < b for a, b in code):
            continue
        nums = _expand(m.group(1))
        if nums:
            out.append((m.start(), m.end(), nums))
    return out


def _expand(body: str) -> list[int]:
    nums: list[int] = []
    for part in re.split(r"\s*,\s*", body.strip()):
        bounds = re.split(r"\s*[-–]\s*", part)
        if len(bounds) == 1:
            nums.append(int(bounds[0]))
        elif len(bounds) == 2:
            lo, hi = int(bounds[0]), int(bounds[1])
            if not lo <= hi <= lo + MAX_RANGE:
                return []
            nums.extend(range(lo, hi + 1))
        else:
            return []
    return nums


def _rewrite(text: str, replace: Callable[[list[int]], str]) -> str:
    """Replace each marker with `replace(nums)`; an empty result also eats one preceding space."""
    out: list[str] = []
    last = 0
    for start, end, nums in _markers(text):
        before = text[last:start]
        new = replace(nums)
        if not new and before.endswith(" "):
            before = before[:-1]
        out.append(before)
        out.append(new)
        last = end
    out.append(text[last:])
    return "".join(out)
