"""Pydantic 请求模型与输入校验。"""
from __future__ import annotations

import math
import re
from datetime import datetime
from typing import Any, Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .config import LOCAL_TZ
from .layout_utils import ITEM_TYPES, normalize_rotation

USERNAME_RE = re.compile(r"^[A-Za-z0-9_\u4e00-\u9fff]{3,24}$")
ITEM_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
TIME_RE = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")


class RegisterRequest(BaseModel):
    username: str = Field(min_length=3, max_length=24)
    password: str = Field(min_length=6, max_length=72)
    role: Literal["tourist"] = "tourist"

    @field_validator("username")
    @classmethod
    def check_username(cls, value: str) -> str:
        value = value.strip()
        if not USERNAME_RE.fullmatch(value):
            raise ValueError("用户名须为 3–24 位中文、字母、数字或下划线")
        return value

    @field_validator("password")
    @classmethod
    def check_password_bytes(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 72:
            raise ValueError("密码过长（UTF-8 编码不能超过 72 字节）")
        return value


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=32)
    password: str = Field(min_length=1, max_length=72)


class LayoutItem(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    type: Literal["table_round", "table_square", "table_long", "chair"]
    x: float
    y: float
    width: float = Field(gt=0, le=500)
    height: float = Field(gt=0, le=500)
    rotation: float = 0
    seats: int | None = Field(default=None, ge=0, le=50)
    origin: Literal["base", "added", "template", "custom"] | None = None

    @field_validator("id")
    @classmethod
    def check_id(cls, value: str) -> str:
        if not ITEM_ID_RE.fullmatch(value):
            raise ValueError("元素 id 只能包含 1–64 位字母、数字、下划线或连字符")
        return value

    @field_validator("x", "y", "width", "height", "rotation")
    @classmethod
    def check_finite(cls, value: float) -> float:
        if not math.isfinite(float(value)):
            raise ValueError("坐标与尺寸必须是有限数字")
        return float(value)

    @field_validator("rotation")
    @classmethod
    def normalize_angle(cls, value: float) -> float:
        return normalize_rotation(value)


class Layout(BaseModel):
    model_config = ConfigDict(extra="ignore")

    width: float = Field(gt=0, le=2000)
    height: float = Field(gt=0, le=2000)
    items: list[LayoutItem] = Field(default_factory=list, max_length=120)

    @model_validator(mode="after")
    def unique_ids(self) -> "Layout":
        seen: set[str] = set()
        for item in self.items:
            if item.id in seen:
                raise ValueError(f"布局中存在重复的元素 id：{item.id}")
            seen.add(item.id)
        return self

    def as_dict(self) -> dict[str, Any]:
        return self.model_dump()


class HallLayoutUpdate(BaseModel):
    layout: Layout
    hall_table_stock: int = Field(ge=0, le=100)
    hall_chair_stock: int = Field(ge=0, le=200)


class RoomTemplateCreate(BaseModel):
    room_id: int = Field(gt=0)
    name: str = Field(min_length=2, max_length=60)
    description: str = Field(default="", max_length=500)
    capacity: int = Field(ge=1, le=50)
    layout: Layout

    @field_validator("name", "description")
    @classmethod
    def strip_text(cls, value: str) -> str:
        return value.strip()


class RoomTemplateUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=60)
    description: str | None = Field(default=None, max_length=500)
    capacity: int | None = Field(default=None, ge=1, le=50)
    layout: Layout | None = None

    @field_validator("name", "description")
    @classmethod
    def strip_text(cls, value: str | None) -> str | None:
        return value.strip() if isinstance(value, str) else value


class TemplateReviewRequest(BaseModel):
    status: Literal["published", "rejected"]
    note: str = Field(default="", max_length=500)

    @model_validator(mode="after")
    def rejection_needs_note(self) -> "TemplateReviewRequest":
        if self.status == "rejected" and not self.note.strip():
            raise ValueError("驳回模板时请填写审核说明")
        return self


class _TimeWindowMixin(BaseModel):
    open_time: str
    close_time: str

    @field_validator("open_time", "close_time")
    @classmethod
    def check_time_format(cls, value: str) -> str:
        if not TIME_RE.fullmatch(value):
            raise ValueError("时间格式应为 HH:MM")
        return value

    @model_validator(mode="after")
    def check_window(self):
        if self.open_time >= self.close_time:
            raise ValueError("结束营业时间必须晚于开始时间")
        return self


class RoomCreate(_TimeWindowMixin):
    name: str = Field(min_length=2, max_length=40)
    capacity: int = Field(ge=1, le=50)
    price: float | None = Field(default=0, ge=0, le=99999)
    description: str = Field(default="", max_length=500)
    width: int = Field(default=640, ge=400, le=1200)
    height: int = Field(default=460, ge=300, le=900)
    theme: Literal["forest", "starlight", "ember", "ocean"] = "forest"

    @field_validator("name", "description")
    @classmethod
    def strip_room_text(cls, value: str) -> str:
        return value.strip()


class RoomUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=40)
    capacity: int | None = Field(default=None, ge=1, le=50)
    price: float | None = Field(default=None, ge=0, le=99999)
    open_time: str | None = None
    close_time: str | None = None
    description: str | None = Field(default=None, max_length=500)
    width: int | None = Field(default=None, ge=400, le=1200)
    height: int | None = Field(default=None, ge=300, le=900)
    theme: Literal["forest", "starlight", "ember", "ocean"] | None = None
    is_active: bool | None = None

    @field_validator("name", "description")
    @classmethod
    def strip_room_text(cls, value: str | None) -> str | None:
        return value.strip() if isinstance(value, str) else value


def _to_local_naive(value: datetime) -> datetime:
    if value.tzinfo is not None:
        value = value.astimezone(ZoneInfo(LOCAL_TZ)).replace(tzinfo=None)
    return value.replace(microsecond=0)


class ReservationCreate(BaseModel):
    area_type: Literal["hall", "room"]
    room_id: int | None = Field(default=None, gt=0)
    template_id: int | None = Field(default=None, gt=0)
    start_time: datetime
    end_time: datetime
    party_size: int = Field(ge=1, le=50)
    layout: Layout | None = None
    note: str = Field(default="", max_length=500)
    save_as_draft: bool = False

    @field_validator("start_time", "end_time")
    @classmethod
    def localize_times(cls, value: datetime) -> datetime:
        return _to_local_naive(value)

    @field_validator("note")
    @classmethod
    def clean_note(cls, value: str) -> str:
        return value.strip()

    @model_validator(mode="after")
    def check_times(self) -> "ReservationCreate":
        if self.end_time <= self.start_time:
            raise ValueError("结束时间必须晚于开始时间")
        return self


class ReservationUpdate(BaseModel):
    start_time: datetime | None = None
    end_time: datetime | None = None
    party_size: int | None = Field(default=None, ge=1, le=50)
    template_id: int | None = Field(default=None, gt=0)
    layout: Layout | None = None
    note: str | None = Field(default=None, max_length=500)
    save_as_draft: bool = False

    @field_validator("start_time", "end_time")
    @classmethod
    def localize_times(cls, value: datetime | None) -> datetime | None:
        return _to_local_naive(value) if value is not None else None

    @field_validator("note")
    @classmethod
    def clean_note(cls, value: str | None) -> str | None:
        return value.strip() if isinstance(value, str) else value


class ReservationStatusUpdate(BaseModel):
    status: Literal["confirmed", "rejected", "needs_adjust", "completed"]
    note: str = Field(default="", max_length=500)

    @field_validator("note")
    @classmethod
    def clean_status_note(cls, value: str) -> str:
        return value.strip()


class AdminReservationStatusUpdate(BaseModel):
    status: Literal["cancelled", "rejected", "completed"]
    note: str = Field(default="", max_length=500)

    @field_validator("note")
    @classmethod
    def clean_admin_note(cls, value: str) -> str:
        return value.strip()

