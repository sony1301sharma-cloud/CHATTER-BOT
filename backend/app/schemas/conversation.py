import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class _ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class ConversationCreate(BaseModel):
    title: str | None = Field(default=None, max_length=200)


class ConversationUpdate(BaseModel):
    title: str = Field(min_length=1, max_length=200)

    @field_validator("title")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Title must not be blank")
        return v


class ConversationOut(_ORM):
    id: uuid.UUID
    title: str
    created_at: datetime
    updated_at: datetime


class ConversationListItem(_ORM):
    id: uuid.UUID
    title: str
    updated_at: datetime


class ConversationList(BaseModel):
    items: list[ConversationListItem]
    next_cursor: str | None


class DocumentOut(_ORM):
    id: uuid.UUID
    filename: str
    mime_type: str
    size_bytes: int
    page_count: int | None
    status: Literal["processing", "ready", "failed"]
    error: str | None
    created_at: datetime


class MessageOut(_ORM):
    id: uuid.UUID
    role: Literal["user", "assistant"]
    content: str
    status: Literal["complete", "stopped", "error"]
    citations: list[dict[str, Any]]
    tool_calls: list[dict[str, Any]]
    feedback: int
    created_at: datetime


class ConversationDetail(ConversationOut):
    documents: list[DocumentOut]
    messages: list[MessageOut]


class AttachDocumentRequest(BaseModel):
    document_id: uuid.UUID


class FeedbackRequest(BaseModel):
    value: Literal[-1, 0, 1]
