import uuid

from app.db import SessionFactory
from app.models import Chunk, Document, DocumentStatus
from app.services import retriever
from app.services.retriever import HybridPgRetriever, hybrid_search, rrf_merge
from tests.fakes import embed


def test_rrf_ordering():
    # b is 2nd in both lists, a is 1st in one only; b must win by summing contributions.
    top = rrf_merge(["a", "b", "c"], ["d", "b", "e"], k=3)
    assert [cid for cid, _ in top][0] == "b"
    assert {cid for cid, _ in top} == {"b", "a", "d"}
    assert top[0][1] > top[1][1]


async def _seed(make_user, texts: list[tuple[str, int]]):
    user = await make_user()
    uid = uuid.UUID(user.id)
    async with SessionFactory() as s:
        doc = Document(
            user_id=uid,
            filename="dbms.pdf",
            stored_path="x/y.pdf",
            mime_type="application/pdf",
            size_bytes=1,
            status=DocumentStatus.ready,
        )
        s.add(doc)
        await s.flush()
        s.add_all(
            Chunk(
                document_id=doc.id,
                user_id=uid,
                chunk_index=i,
                page=page,
                content=text,
                embedding=embed(text),
                metadata_={},
            )
            for i, (text, page) in enumerate(texts)
        )
        await s.commit()
        return uid, doc.id


async def test_hybrid_search_ranks_relevant_chunk_first(make_user):
    uid, doc_id = await _seed(
        make_user,
        [
            ("normalization removes redundancy using functional dependencies", 4),
            ("transactions provide atomicity consistency isolation durability", 7),
            ("indexes such as btree speed up lookups", 9),
        ],
    )
    hits = await hybrid_search(uid, [doc_id], "ACID transactions isolation")
    assert hits[0]["page"] == 7
    assert hits[0]["filename"] == "dbms.pdf"
    assert set(hits[0]) == {"chunk_id", "document_id", "filename", "page", "content", "similarity"}


async def test_guardrail_returns_empty_for_unrelated_query(make_user):
    uid, doc_id = await _seed(make_user, [("transactions provide atomicity", 1)])
    assert await hybrid_search(uid, [doc_id], "zebra quantum giraffe") == []


async def test_scoped_to_user_and_documents(make_user):
    uid, doc_id = await _seed(make_user, [("transactions provide atomicity", 1)])
    assert await hybrid_search(uuid.uuid4(), [doc_id], "transactions") == []
    assert await hybrid_search(uid, [uuid.uuid4()], "transactions") == []


async def test_langchain_retriever_wrapper(make_user):
    uid, doc_id = await _seed(make_user, [("transactions provide atomicity", 3)])
    docs = await HybridPgRetriever(user_id=uid, document_ids=[doc_id]).ainvoke("transactions")
    assert docs and docs[0].metadata["page"] == 3


async def test_rewrite_skipped_without_history():
    assert await retriever.rewrite_query("what is it", []) == "what is it"
