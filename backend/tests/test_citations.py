from app.services.citations import SourceRegistry, strip_markers


def _registry(n: int) -> SourceRegistry:
    reg = SourceRegistry()
    for i in range(1, n + 1):
        reg.add_document(
            chunk_id=f"c{i}", document_id="d1", filename="a.pdf", page=i, content=f"text {i}"
        )
    return reg


def test_finalize_keeps_cited_only_and_renumbers_by_first_appearance():
    reg = _registry(8)
    text, items = reg.finalize("Fact one [7]. Fact two [3]. Again [7].")
    assert text == "Fact one [1]. Fact two [2]. Again [1]."
    assert [c["n"] for c in items] == [1, 2]
    assert [c["page"] for c in items] == [7, 3]


def test_finalize_adjacent_markers():
    text, items = _registry(8).finalize("Claim [3][7]")
    assert text == "Claim [1][2]"
    assert len(items) == 2


def test_finalize_strips_unregistered_numbers_with_one_preceding_space():
    text, items = _registry(3).finalize("Known [2], bogus [9]. Also  [8] and[7].")
    assert text == "Known [1], bogus. Also  and[7]."
    assert [c["page"] for c in items] == [2]


def test_finalize_leaves_code_alone():
    reg = _registry(3)
    src = "Cite [3].\n```py\nx = a[1] + [2]\n```\nUse `arr[2]` and `[3]` here; also b[1] [2]."
    text, items = reg.finalize(src)
    assert text == src.replace("Cite [3]", "Cite [1]")
    assert [c["page"] for c in items] == [3, 2]


def test_finalize_identifier_adjacent_marker_untouched():
    text, items = _registry(3).finalize("see a[1] and items[2]")
    assert text == "see a[1] and items[2]" and items == []


def test_finalize_unterminated_fence_is_code():
    text, items = _registry(3).finalize("ok [2]\n```\n[1] still code")
    assert text == "ok [1]\n```\n[1] still code"
    assert [c["page"] for c in items] == [2]


def test_finalize_grouped_forms():
    reg = _registry(6)
    text, items = reg.finalize("A [5, 3]. B [2-4]. C [3,9].")
    assert text == "A [1][2]. B [3][2][4]. C [2]."
    assert [c["page"] for c in items] == [5, 3, 2, 4]
    text, _ = _registry(3).finalize("D [1–2]")
    assert text == "D [1][2]"


def test_finalize_absurd_range_is_left_alone():
    text, items = _registry(3).finalize("x [1-9999]")
    assert text == "x [1-9999]" and items == []


def test_strip_markers():
    assert strip_markers("A [1][2] b [3, 4] c [5-6]. `x[1]` and `[2]`") == (
        "A b c. `x[1]` and `[2]`"
    )
    assert strip_markers("```\n[1]\n```") == "```\n[1]\n```"


def test_finalize_no_citations():
    text, items = _registry(3).finalize("No markers here.")
    assert text == "No markers here." and items == []


def test_dedupe_and_shape():
    reg = SourceRegistry()
    a = reg.add_document(chunk_id="x", document_id="d", filename="f.pdf", page=1, content="y" * 500)
    b = reg.add_document(chunk_id="x", document_id="d", filename="f.pdf", page=1, content="y")
    w = reg.add_web(title="T", url="https://u", source="S", published_at=None)
    assert (a, b, w) == (1, 1, 2)
    _, items = reg.finalize("[1][2]")
    assert len(items[0]["snippet"]) == 300
    assert set(items[1]) == set(items[0])
    assert items[1]["type"] == "web" and items[1]["url"] == "https://u"
