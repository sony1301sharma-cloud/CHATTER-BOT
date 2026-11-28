import logging
import uuid
from collections.abc import Sequence

from langchain_core.messages import BaseMessage
from langchain_core.tools import StructuredTool
from pydantic import BaseModel, Field

from app.services import retriever
from app.services.citations import SourceRegistry

logger = logging.getLogger("chatter.tools")

NO_RELEVANT_CONTENT = (
    "NO_RELEVANT_CONTENT: The attached documents do not contain information about this."
)


class SearchDocumentsArgs(BaseModel):
    query: str = Field(description="What to look for in the attached documents")


def make_search_documents_tool(
    user_id: uuid.UUID,
    document_ids: Sequence[uuid.UUID],
    registry: SourceRegistry,
    recent_messages: Sequence[BaseMessage] = (),
) -> StructuredTool:
    async def search_documents(query: str) -> str:
        standalone = await retriever.rewrite_query(query, recent_messages)
        hits = await retriever.hybrid_search(user_id, document_ids, standalone)
        if not hits:
            registry.last_tool_info = {"summary": "no relevant passages", "source_count": 0}
            return NO_RELEVANT_CONTENT
        blocks = []
        for h in hits:
            n = registry.add_document(
                chunk_id=h["chunk_id"],
                document_id=h["document_id"],
                filename=h["filename"],
                page=h["page"],
                content=h["content"],
            )
            where = f"{h['filename']}, page {h['page']}" if h["page"] is not None else h["filename"]
            blocks.append(f"[{n}] ({where})\n{h['content']}")
        n_docs = len({h["document_id"] for h in hits})
        registry.last_tool_info = {
            "summary": f"{len(hits)} passages from {n_docs} document{'s' if n_docs != 1 else ''}",
            "source_count": len(hits),
        }
        return "\n\n".join(blocks)

    return StructuredTool.from_function(
        coroutine=search_documents,
        name="search_documents",
        description=(
            "Search the user's uploaded documents attached to this conversation. "
            "Use for any question that may be answered by those documents."
        ),
        args_schema=SearchDocumentsArgs,
    )
