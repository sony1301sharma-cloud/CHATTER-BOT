"""Hybrid retrieval: pgvector cosine + Postgres FTS, merged with Reciprocal Rank Fusion."""

import logging
import uuid
from collections.abc import Sequence
from typing import Any

from langchain_core.callbacks import (
    AsyncCallbackManagerForRetrieverRun,
    CallbackManagerForRetrieverRun,
)
from langchain_core.documents import Document as LCDocument
from langchain_core.messages import BaseMessage
from langchain_core.retrievers import BaseRetriever
from sqlalchemy import func, select, text

from app.config import get_settings
from app.db import SessionFactory
from app.models import Chunk, Document
from app.services import llm, memory

logger = logging.getLogger("chatter.retriever")

CANDIDATES = 20
RRF_K = 60


def rrf_merge(
    vector_ids: Sequence[Any], keyword_ids: Sequence[Any], k: int
) -> list[tuple[Any, float]]:
    """Reciprocal Rank Fusion over two ranked id lists; returns top-k (id, score)."""
    scores: dict[Any, float] = {}
    for ranked in (vector_ids, keyword_ids):
        for rank, cid in enumerate(ranked, start=1):
            scores[cid] = scores.get(cid, 0.0) + 1.0 / (RRF_K + rank)
    return sorted(scores.items(), key=lambda kv: kv[1], reverse=True)[:k]


async def hybrid_search(
    user_id: uuid.UUID,
    document_ids: Sequence[uuid.UUID],
    query: str,
    k: int | None = None,
) -> list[dict[str, Any]]:
    settings = get_settings()
    k = k or settings.rag_top_k
    if not document_ids or not query.strip():
        return []

    qvec = await llm.get_embeddings().aembed_query(query, task_type="retrieval_query")
    scope = (Chunk.user_id == user_id, Chunk.document_id.in_(list(document_ids)))

    async with SessionFactory() as session:
        # Filters apply after the HNSW scan; widen it and let it keep scanning (pgvector >= 0.8)
        # so a restrictive user/document scope doesn't starve the candidate list.
        await session.execute(text("SET LOCAL hnsw.ef_search = 100"))
        await session.execute(text("SET LOCAL hnsw.iterative_scan = relaxed_order"))
        distance = Chunk.embedding.cosine_distance(qvec)
        vec_rows = (
            await session.execute(
                select(Chunk.id, distance.label("dist"))
                .where(*scope)
                .order_by(distance)
                .limit(CANDIDATES)
            )
        ).all()
        # relaxed_order returns rows only approximately sorted; restore exact distance order
        vec_rows = sorted(vec_rows, key=lambda r: r.dist)
        tsq = func.websearch_to_tsquery("english", query)
        kw_rows = (
            await session.execute(
                select(Chunk.id)
                .where(*scope, Chunk.tsv.op("@@")(tsq))
                .order_by(func.ts_rank_cd(Chunk.tsv, tsq).desc())
                .limit(CANDIDATES)
            )
        ).all()

        similarity = {r.id: 1.0 - float(r.dist) for r in vec_rows}
        best = max(similarity.values(), default=0.0)
        if best < settings.rag_min_similarity and not kw_rows:
            return []

        top = rrf_merge([r.id for r in vec_rows], [r.id for r in kw_rows], k)
        if not top:
            return []
        rows = (
            await session.execute(
                select(Chunk.id, Chunk.document_id, Chunk.page, Chunk.content, Document.filename)
                .join(Document, Document.id == Chunk.document_id)
                .where(Chunk.id.in_([cid for cid, _ in top]))
            )
        ).all()
        by_id = {r.id: r for r in rows}
        return [
            {
                "chunk_id": str(cid),
                "document_id": str(by_id[cid].document_id),
                "filename": by_id[cid].filename,
                "page": by_id[cid].page,
                "content": by_id[cid].content,
                "similarity": similarity.get(cid, 0.0),
            }
            for cid, _ in top
            if cid in by_id
        ]


async def rewrite_query(query: str, recent: Sequence[BaseMessage]) -> str:
    """Make a follow-up question standalone using the last 4 messages (cheap model)."""
    if not recent:
        return query
    prompt = memory.load_prompt("rewrite")
    convo = "\n".join(
        f"{'User' if m.type == 'human' else 'Assistant'}: {str(m.content)[:600]}"
        for m in list(recent)[-4:]
    )
    try:
        out = await llm.quick_completion(prompt, f"{convo}\n\nQuestion: {query}")
    except Exception as exc:
        logger.warning("rewrite_failed error=%s", type(exc).__name__)
        return query
    return out.strip().strip('"') or query


class HybridPgRetriever(BaseRetriever):
    """LangChain retriever wrapper around `hybrid_search` (async only)."""

    user_id: uuid.UUID
    document_ids: list[uuid.UUID]
    k: int = 5

    def _get_relevant_documents(
        self, query: str, *, run_manager: CallbackManagerForRetrieverRun
    ) -> list[LCDocument]:
        raise NotImplementedError("HybridPgRetriever is async only; use ainvoke")

    async def _aget_relevant_documents(
        self, query: str, *, run_manager: AsyncCallbackManagerForRetrieverRun
    ) -> list[LCDocument]:
        hits = await hybrid_search(self.user_id, self.document_ids, query, self.k)
        return [
            LCDocument(
                page_content=h["content"],
                metadata={key: h[key] for key in h if key != "content"},
            )
            for h in hits
        ]
