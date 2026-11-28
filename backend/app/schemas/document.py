import uuid

from pydantic import BaseModel, ConfigDict

from app.schemas.conversation import DocumentOut

__all__ = ["ChunkOut", "DocumentList", "DocumentOut"]


class ChunkOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    page: int | None
    content: str


class DocumentList(BaseModel):
    items: list[DocumentOut]
