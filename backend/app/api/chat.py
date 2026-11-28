import uuid
from typing import Annotated

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, update
from sse_starlette import EventSourceResponse

from app.api.deps import CurrentUser, SessionDep
from app.core.limiter import limiter
from app.models import Conversation, Message, MessageRole, MessageStatus
from app.services import agent, memory
from app.services import conversations as conv_svc

router = APIRouter(prefix="/chat", tags=["chat"])


class ChatRequest(BaseModel):
    conversation_id: uuid.UUID | None = None
    content: Annotated[str, Field(min_length=1, max_length=8000)]

    @field_validator("content")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Message must not be blank")
        return v


@router.post("/stream")
@limiter.limit("30/minute")
async def stream_chat(
    request: Request, body: ChatRequest, user: CurrentUser, session: SessionDep
) -> EventSourceResponse:
    if body.conversation_id is None:
        conv = await conv_svc.create_conversation(session, user.id, None)
    else:
        conv = await conv_svc.get_owned(session, user.id, body.conversation_id)

    user_msg = Message(conversation_id=conv.id, role=MessageRole.user, content=body.content)
    session.add(user_msg)
    await session.flush()
    # Assistant row is created up front; it stays `error` until the turn completes or is stopped.
    assistant_msg = Message(
        conversation_id=conv.id, role=MessageRole.assistant, content="", status=MessageStatus.error
    )
    session.add(assistant_msg)
    await session.flush()
    await session.execute(
        update(Conversation)
        .where(Conversation.id == conv.id)
        .values(updated_at=func.clock_timestamp())
    )
    ids = (conv.id, user_msg.id, assistant_msg.id)
    first = conv.title == memory.DEFAULT_TITLE
    await session.commit()

    events = agent.run_turn(
        user_id=user.id,
        conversation_id=ids[0],
        user_message_id=ids[1],
        assistant_message_id=ids[2],
        user_text=body.content,
        first_exchange=first,
        request=request,
    )
    return EventSourceResponse(events, ping=15, headers={"X-Accel-Buffering": "no"})
