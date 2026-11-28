from datetime import datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from langchain_core.tools import StructuredTool
from pydantic import BaseModel, Field


class DateTimeArgs(BaseModel):
    timezone: str = Field(default="Asia/Kolkata", description="IANA timezone name")


async def get_current_datetime(timezone: str = "Asia/Kolkata") -> str:
    try:
        now = datetime.now(ZoneInfo(timezone))
    except (ZoneInfoNotFoundError, ValueError, OSError):
        return f"UNKNOWN_TIMEZONE: '{timezone}' is not a valid IANA timezone name."
    return now.strftime("%A, %d %B %Y, %H:%M:%S %Z (UTC%z)")


def make_datetime_tool() -> StructuredTool:
    return StructuredTool.from_function(
        coroutine=get_current_datetime,
        name="get_current_datetime",
        description=(
            "Get the current date and time in a given IANA timezone (default Asia/Kolkata). "
            "Use when the user asks for today's date, the time, or relative dates."
        ),
        args_schema=DateTimeArgs,
    )
