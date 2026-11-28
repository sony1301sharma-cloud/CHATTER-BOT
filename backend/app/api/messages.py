import uuid

from fastapi import APIRouter, Response

from app.api.deps import CurrentUser, SessionDep
from app.schemas.conversation import FeedbackRequest
from app.services import conversations as svc

router = APIRouter(prefix="/messages", tags=["messages"])


@router.post("/{message_id}/feedback", status_code=204)
async def feedback(
    message_id: uuid.UUID, body: FeedbackRequest, user: CurrentUser, session: SessionDep
) -> Response:
    await svc.set_feedback(session, user.id, message_id, body.value)
    return Response(status_code=204)
