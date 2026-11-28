import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, File, Form, Request, Response, UploadFile
from fastapi.responses import FileResponse

from app.api.deps import CurrentUser, SessionDep
from app.config import get_settings
from app.core.errors import AppError, NotFoundError
from app.core.limiter import limiter
from app.schemas.document import ChunkOut, DocumentList, DocumentOut
from app.services import documents as svc
from app.services import ingestion, storage

router = APIRouter(prefix="/documents", tags=["documents"])


def _too_large() -> AppError:
    return AppError(
        413, "file_too_large", f"File exceeds the {get_settings().max_upload_mb} MB upload limit"
    )


@router.post("", status_code=202, response_model=DocumentOut)
@limiter.limit("20/minute")
async def upload_document(
    request: Request,
    background: BackgroundTasks,
    user: CurrentUser,
    session: SessionDep,
    file: Annotated[UploadFile, File()],
    conversation_id: Annotated[uuid.UUID | None, Form()] = None,
) -> DocumentOut:
    limit = get_settings().max_upload_mb * 1024 * 1024
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > limit + 1024 * 1024:
        raise _too_large()
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise _too_large()
    doc = await svc.create_document(
        session, user.id, file.filename or "", file.content_type, data, conversation_id
    )
    out = DocumentOut.model_validate(doc)
    await session.commit()  # must be visible before the background task opens its own session
    background.add_task(ingestion.process_document, doc.id)
    return out


@router.get("", response_model=DocumentList)
async def list_documents(user: CurrentUser, session: SessionDep) -> DocumentList:
    docs = await svc.list_documents(session, user.id)
    return DocumentList(items=[DocumentOut.model_validate(d) for d in docs])


@router.get("/{document_id}", response_model=DocumentOut)
async def get_document(
    document_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> DocumentOut:
    return DocumentOut.model_validate(await svc.get_owned(session, user.id, document_id))


@router.get("/{document_id}/file")
async def get_document_file(
    document_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> FileResponse:
    doc = await svc.get_owned(session, user.id, document_id)
    try:
        path = storage.resolve(doc.stored_path)
    except ValueError as exc:
        raise NotFoundError("File not found") from exc
    if not path.is_file():
        raise NotFoundError("File not found")
    return FileResponse(
        path, media_type=doc.mime_type, filename=doc.filename, content_disposition_type="inline"
    )


@router.get("/{document_id}/chunks/{chunk_id}", response_model=ChunkOut)
async def get_chunk(
    document_id: uuid.UUID, chunk_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> ChunkOut:
    return ChunkOut.model_validate(await svc.get_chunk(session, user.id, document_id, chunk_id))


@router.delete("/{document_id}", status_code=204)
async def delete_document(
    document_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    stored = await svc.delete_document(session, user.id, document_id)
    await session.commit()
    await storage.delete(stored)  # only after the DB commit succeeded
    return Response(status_code=204)
