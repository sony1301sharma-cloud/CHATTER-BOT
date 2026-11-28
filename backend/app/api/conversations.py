import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response

from app.api.deps import CurrentUser, SessionDep
from app.schemas.conversation import (
    AttachDocumentRequest,
    ConversationCreate,
    ConversationDetail,
    ConversationList,
    ConversationListItem,
    ConversationOut,
    ConversationUpdate,
    DocumentOut,
    MessageOut,
)
from app.services import conversations as svc

router = APIRouter(prefix="/conversations", tags=["conversations"])


@router.get("", response_model=ConversationList)
async def list_conversations(
    user: CurrentUser,
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    cursor: str | None = None,
) -> ConversationList:
    rows, next_cursor = await svc.list_conversations(session, user.id, limit, cursor)
    return ConversationList(
        items=[ConversationListItem.model_validate(r) for r in rows], next_cursor=next_cursor
    )


@router.post("", status_code=201, response_model=ConversationOut)
async def create_conversation(
    body: ConversationCreate, user: CurrentUser, session: SessionDep
) -> ConversationOut:
    conv = await svc.create_conversation(session, user.id, body.title)
    return ConversationOut.model_validate(conv)


@router.get("/{conversation_id}", response_model=ConversationDetail)
async def get_conversation(
    conversation_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> ConversationDetail:
    conv, docs, msgs = await svc.get_detail(session, user.id, conversation_id)
    return ConversationDetail(
        **ConversationOut.model_validate(conv).model_dump(),
        documents=[DocumentOut.model_validate(d) for d in docs],
        messages=[MessageOut.model_validate(m) for m in msgs],
    )


@router.patch("/{conversation_id}", response_model=ConversationOut)
async def rename_conversation(
    conversation_id: uuid.UUID, body: ConversationUpdate, user: CurrentUser, session: SessionDep
) -> ConversationOut:
    conv = await svc.rename(session, user.id, conversation_id, body.title)
    return ConversationOut.model_validate(conv)


@router.delete("/{conversation_id}", status_code=204)
async def delete_conversation(
    conversation_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await svc.delete_conversation(session, user.id, conversation_id)
    return Response(status_code=204)


@router.post("/{conversation_id}/documents", status_code=204)
async def attach_document(
    conversation_id: uuid.UUID,
    body: AttachDocumentRequest,
    user: CurrentUser,
    session: SessionDep,
) -> Response:
    await svc.attach_document(session, user.id, conversation_id, body.document_id)
    return Response(status_code=204)


@router.delete("/{conversation_id}/documents/{document_id}", status_code=204)
async def detach_document(
    conversation_id: uuid.UUID, document_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await svc.detach_document(session, user.id, conversation_id, document_id)
    return Response(status_code=204)
