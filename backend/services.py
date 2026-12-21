"""业务规则：布局规范化、时段/库存/冲突校验、预约流转辅助、序列化与审计。"""
from __future__ import annotations

import copy
import math
import threading
from datetime import datetime, time
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from .layout_utils import (
    SEVERE_OVERLAP_RATIO,
    analyze_layout,
    count_items,
    is_table,
)
from .models import (
    AuditLog,
    HallBaseLayout,
    LayoutOrder,
    Reservation,
    Room,
    RoomTemplate,
    User,
    Venue,
)

RESERVATION_STATUSES = [
    "draft",
    "pending_merchant",
    "confirmed",
    "needs_adjust",
    "rejected",
    "cancelled",
    "completed",
]
TEMPLATE_STATUSES = ["draft", "pending_review", "published", "rejected"]
ROLES = ["tourist", "merchant", "admin"]
HOLDING_STATUSES = ("pending_merchant", "confirmed", "needs_adjust")
TERMINAL_RESERVATION_STATUSES = {"rejected", "cancelled", "completed"}

# 单进程内串行化所有会改写预约/库存的请求，避免 SQLite 上“检查后再写入”的竞态。
# uvicorn 的 --reload 开发模式与默认单 worker 部署都适用。
BOOKING_LOCK = threading.RLock()


class ServiceError(Exception):
    """可直接由全局异常处理器转换为 HTTP 错误响应的业务异常。"""

    def __init__(self, message: str, status_code: int = 422, code: str = "business_rule_violation"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


def now_local() -> datetime:
    return datetime.now().replace(microsecond=0)


def get_venue(db: Session) -> Venue:
    venue = db.query(Venue).order_by(Venue.id).first()
    if venue is None:
        raise ServiceError("场地尚未初始化，请检查演示数据", status_code=500, code="venue_missing")
    return venue


def get_room(db: Session, room_id: int) -> Room:
    room = db.get(Room, room_id)
    if room is None:
        raise ServiceError("包厢不存在", status_code=404, code="room_not_found")
    return room


def get_base_layout(db: Session, venue_id: int) -> HallBaseLayout:
    base = db.query(HallBaseLayout).filter(HallBaseLayout.venue_id == venue_id).first()
    if base is None:
        raise ServiceError("大厅基准布局尚未初始化", status_code=500, code="base_layout_missing")
    return base


def get_reservation(db: Session, reservation_id: int) -> Reservation:
    reservation = db.get(Reservation, reservation_id)
    if reservation is None:
        raise ServiceError("预约不存在", status_code=404, code="reservation_not_found")
    return reservation


def _hhmm(value: str) -> time:
    try:
        return time.fromisoformat(value)
    except ValueError as exc:
        raise ServiceError("营业时间配置不合法", status_code=500, code="invalid_venue_time") from exc


def validate_time_window(
    start_time: datetime,
    end_time: datetime,
    open_time: str,
    close_time: str,
    *,
    require_future: bool = True,
) -> None:
    if end_time <= start_time:
        raise ServiceError("结束时间必须晚于开始时间", code="invalid_time_range")
    if start_time.date() != end_time.date():
        raise ServiceError("预约须在同一天内开始并结束，暂不支持跨日时段", code="cross_day_not_supported")
    open_at = datetime.combine(start_time.date(), _hhmm(open_time))
    close_at = datetime.combine(end_time.date(), _hhmm(close_time))
    if start_time < open_at or end_time > close_at:
        raise ServiceError(
            f"预约时间须在营业时段 {open_time}–{close_time} 内", code="outside_opening_hours"
        )
    if require_future and start_time <= now_local():
        raise ServiceError("预约开始时间必须晚于当前时间", code="time_in_past")


def _ensure_geometry(
    layout: dict[str, Any],
    width: float,
    height: float,
    label: str,
    *,
    block_severe: bool = True,
) -> dict[str, Any]:
    analysis = analyze_layout(layout, width, height)
    if analysis["out_of_bounds"]:
        ids = "、".join(str(item["id"]) for item in analysis["out_of_bounds"][:4])
        more = " 等" if len(analysis["out_of_bounds"]) > 4 else ""
        raise ServiceError(
            f"{label}中有 {len(analysis['out_of_bounds'])} 个元素超出场地边界：{ids}{more}",
            code="layout_out_of_bounds",
        )
    if block_severe and analysis["severe_overlaps"]:
        raise ServiceError(
            f"布局存在 {len(analysis['severe_overlaps'])} 处严重重叠"
            f"（重叠面积超过较小元素面积的 {int(SEVERE_OVERLAP_RATIO * 100)}%），请先调整",
            code="severe_overlap",
        )
    return analysis


def canonical_hall_layout(
    db: Session,
    venue: Venue,
    layout: dict[str, Any] | None,
    *,
    check_geometry: bool = True,
    block_severe: bool = True,
) -> tuple[dict[str, Any], dict[str, Any], tuple[int, int]]:
    """校验大厅布局副本，并强制保留基准布局中的元素（只允许移动/旋转这些元素）。"""
    if layout is None:
        raise ServiceError("请提交大厅布局", code="layout_required")
    if not math.isclose(float(layout["width"]), venue.hall_width, abs_tol=0.01) or not math.isclose(
        float(layout["height"]), venue.hall_height, abs_tol=0.01
    ):
        raise ServiceError("大厅布局尺寸与当前场地不一致", code="layout_dimension_mismatch")
    base = get_base_layout(db, venue.id)
    base_items = {item["id"]: item for item in base.layout_json.get("items", [])}
    submitted = {item["id"]: item for item in layout.get("items", [])}
    for base_id, base_item in base_items.items():
        current = submitted.get(base_id)
        if (
            current is None
            or current["type"] != base_item["type"]
            or not math.isclose(float(current["width"]), float(base_item["width"]), abs_tol=0.01)
            or not math.isclose(float(current["height"]), float(base_item["height"]), abs_tol=0.01)
        ):
            raise ServiceError(
                "大厅基准布局中的桌椅不可删除或替换，只能移动、旋转或自行添加新元素",
                code="hall_base_item_missing",
            )
    items = []
    for raw in layout.get("items", []):
        item = copy.deepcopy(raw)
        item["origin"] = "base" if item["id"] in base_items else "added"
        items.append(item)
    canonical = {"width": venue.hall_width, "height": venue.hall_height, "items": items}
    analysis = (
        _ensure_geometry(canonical, venue.hall_width, venue.hall_height, "大厅布局", block_severe=block_severe)
        if check_geometry
        else analyze_layout(canonical, venue.hall_width, venue.hall_height)
    )
    return canonical, analysis, count_items(canonical)


# 供商家维护大厅/模板布局时直接使用（不要求保留基准元素）。
ensure_layout_geometry = _ensure_geometry


def canonical_room_layout(
    db: Session,
    room: Room,
    template_id: int | None,
    layout: dict[str, Any] | None,
    *,
    check_geometry: bool = True,
    block_severe: bool = True,
) -> tuple[dict[str, Any], dict[str, Any], tuple[int, int], RoomTemplate | None]:
    """已上架模板作为权威快照；否则将游客自定义布局规范化为可编辑副本。"""
    template: RoomTemplate | None = None
    if template_id is not None:
        template = db.get(RoomTemplate, template_id)
        if template is None:
            raise ServiceError("所选包厢模板不存在", status_code=404, code="template_not_found")
        if template.status != "published":
            raise ServiceError("该模板尚未上架，无法用于预约，请选择已上架模板或自行定制", code="template_not_published")
        if template.room_id != room.id:
            raise ServiceError("所选模板不属于该包厢", code="template_room_mismatch")
        canonical = copy.deepcopy(template.layout_json)
        if not math.isclose(float(canonical["width"]), room.width, abs_tol=0.01) or not math.isclose(
            float(canonical["height"]), room.height, abs_tol=0.01
        ):
            raise ServiceError("模板尺寸与包厢当前尺寸不一致，请选择其他模板或自行定制", code="template_dimension_mismatch")
    else:
        if layout is None:
            raise ServiceError("请选择上架模板，或提交自定义包厢布局", code="layout_required")
        if not math.isclose(float(layout["width"]), room.width, abs_tol=0.01) or not math.isclose(
            float(layout["height"]), room.height, abs_tol=0.01
        ):
            raise ServiceError("包厢布局尺寸与包厢不一致", code="layout_dimension_mismatch")
        items = []
        for raw in layout.get("items", []):
            item = copy.deepcopy(raw)
            item["origin"] = "custom"
            items.append(item)
        canonical = {"width": room.width, "height": room.height, "items": items}
    analysis = (
        _ensure_geometry(canonical, room.width, room.height, "包厢布局", block_severe=block_severe)
        if check_geometry
        else analyze_layout(canonical, room.width, room.height)
    )
    return canonical, analysis, count_items(canonical), template


def hall_usage(db: Session, start_time: datetime, end_time: datetime, exclude_id: int | None = None) -> tuple[int, int]:
    """同一时段内所有占用中大厅预约的桌椅请求总量（待确认也占库存名额）。"""
    query = db.query(
        func.coalesce(func.sum(Reservation.table_count), 0),
        func.coalesce(func.sum(Reservation.chair_count), 0),
    ).filter(
        Reservation.area_type == "hall",
        Reservation.status.in_(HOLDING_STATUSES),
        Reservation.start_time < end_time,
        Reservation.end_time > start_time,
    )
    if exclude_id is not None:
        query = query.filter(Reservation.id != exclude_id)
    tables, chairs = query.one()
    return int(tables or 0), int(chairs or 0)


def room_conflicts(
    db: Session, room_id: int, start_time: datetime, end_time: datetime, exclude_id: int | None = None
) -> list[Reservation]:
    query = db.query(Reservation).filter(
        Reservation.area_type == "room",
        Reservation.room_id == room_id,
        Reservation.status.in_(HOLDING_STATUSES),
        Reservation.start_time < end_time,
        Reservation.end_time > start_time,
    )
    if exclude_id is not None:
        query = query.filter(Reservation.id != exclude_id)
    return query.order_by(Reservation.start_time).all()


def validate_reservation_data(
    db: Session,
    *,
    venue: Venue,
    area_type: str,
    room_id: int | None,
    template_id: int | None,
    start_time: datetime,
    end_time: datetime,
    party_size: int,
    layout: dict[str, Any] | None,
    exclude_id: int | None = None,
    save_as_draft: bool = False,
) -> dict[str, Any]:
    """统一的创建/修改/重新提交校验入口。"""
    if area_type == "hall":
        if room_id is not None:
            raise ServiceError("大厅预约不能指定包厢", code="hall_room_not_allowed")
        if template_id is not None:
            raise ServiceError("大厅预约不能使用包厢模板", code="hall_template_not_allowed")
        validate_time_window(
            start_time, end_time, venue.open_time, venue.close_time, require_future=not save_as_draft
        )
        canonical, analysis, counts = canonical_hall_layout(
            db, venue, layout, block_severe=not save_as_draft
        )
        room = None
        template = None
        if not save_as_draft:
            used_tables, used_chairs = hall_usage(db, start_time, end_time, exclude_id=exclude_id)
            if used_tables + counts[0] > venue.hall_table_stock:
                raise ServiceError(
                    f"大厅桌子数量超过库存：本单 {counts[0]} 张，同时间其他预约已占用 {used_tables} 张，"
                    f"库存仅 {venue.hall_table_stock} 张",
                    code="hall_table_stock_exceeded",
                )
            if used_chairs + counts[1] > venue.hall_chair_stock:
                raise ServiceError(
                    f"大厅椅子数量超过库存：本单 {counts[1]} 把，同时间其他预约已占用 {used_chairs} 把，"
                    f"库存仅 {venue.hall_chair_stock} 把",
                    code="hall_chair_stock_exceeded",
                )
    elif area_type == "room":
        if room_id is None:
            raise ServiceError("包厢预约必须选择包厢", code="room_required")
        room = get_room(db, room_id)
        if not room.is_active:
            raise ServiceError("该包厢暂未开放预约", code="room_inactive")
        if party_size > room.capacity:
            raise ServiceError(f"人数 {party_size} 超过该包厢容量 {room.capacity} 人", code="party_size_exceeds_capacity")
        validate_time_window(
            start_time, end_time, room.open_time, room.close_time, require_future=not save_as_draft
        )
        canonical, analysis, counts, template = canonical_room_layout(
            db, room, template_id, layout, block_severe=not save_as_draft
        )
        if not save_as_draft:
            conflicts = room_conflicts(db, room.id, start_time, end_time, exclude_id=exclude_id)
            if conflicts:
                raise ServiceError(
                    "包厢时间冲突：该包厢在所选时间段已被预约，请更换时间或选择其他包厢",
                    status_code=409,
                    code="room_time_conflict",
                )
    else:
        raise ServiceError("未知的预约区域", code="invalid_area_type")

    return {
        "area_type": area_type,
        "room": room,
        "template": template,
        "start_time": start_time,
        "end_time": end_time,
        "party_size": party_size,
        "layout": canonical,
        "analysis": analysis,
        "table_count": counts[0],
        "chair_count": counts[1],
    }


def log_audit(
    db: Session,
    user_id: int | None,
    action: str,
    target_type: str,
    target_id: int | None,
    detail: dict[str, Any] | None = None,
) -> AuditLog:
    entry = AuditLog(
        user_id=user_id,
        action=action,
        target_type=target_type,
        target_id=target_id,
        detail_json=detail or {},
        created_at=now_local(),
    )
    db.add(entry)
    return entry


def create_layout_order(db: Session, reservation: Reservation, merchant_note: str | None = None) -> LayoutOrder:
    existing = db.query(LayoutOrder).filter(LayoutOrder.reservation_id == reservation.id).first()
    if existing is not None:
        return existing
    order = LayoutOrder(
        reservation_id=reservation.id,
        layout_json=copy.deepcopy(reservation.layout_json),
        table_count=reservation.table_count,
        chair_count=reservation.chair_count,
        note=reservation.note,
        merchant_note=merchant_note if merchant_note else reservation.merchant_note,
        status="ready",
        created_at=now_local(),
    )
    db.add(order)
    db.flush()
    return order


def serialize_room(db: Session, room: Room) -> dict[str, Any]:
    published = (
        db.query(func.count(RoomTemplate.id))
        .filter(RoomTemplate.room_id == room.id, RoomTemplate.status == "published")
        .scalar()
    )
    return {
        "id": room.id,
        "venue_id": room.venue_id,
        "name": room.name,
        "capacity": room.capacity,
        "price": room.price,
        "open_time": room.open_time,
        "close_time": room.close_time,
        "description": room.description,
        "width": room.width,
        "height": room.height,
        "theme": room.theme,
        "is_active": room.is_active,
        "published_template_count": int(published or 0),
        "created_at": room.created_at,
        "updated_at": room.updated_at,
    }


def serialize_template(db: Session, template: RoomTemplate) -> dict[str, Any]:
    room = db.get(Room, template.room_id)
    creator = db.get(User, template.created_by)
    reviewer = db.get(User, template.reviewed_by) if template.reviewed_by else None
    tables, chairs = count_items(template.layout_json)
    layout_copy = copy.deepcopy(template.layout_json)
    return {
        "id": template.id,
        "room_id": template.room_id,
        "room_name": room.name if room else "已删除包厢",
        "room_theme": room.theme if room else "forest",
        "name": template.name,
        "description": template.description,
        "layout": layout_copy,
        "layout_json": layout_copy,
        "capacity": template.capacity,
        "status": template.status,
        "created_by": template.created_by,
        "created_by_name": creator.username if creator else None,
        "reviewed_by": template.reviewed_by,
        "reviewed_by_name": reviewer.username if reviewer else None,
        "review_note": template.review_note,
        "table_count": tables,
        "chair_count": chairs,
        "created_at": template.created_at,
        "updated_at": template.updated_at,
    }


def serialize_reservation(db: Session, reservation: Reservation) -> dict[str, Any]:
    owner = db.get(User, reservation.user_id)
    room = db.get(Room, reservation.room_id) if reservation.room_id else None
    template = db.get(RoomTemplate, reservation.template_id) if reservation.template_id else None
    order = db.query(LayoutOrder).filter(LayoutOrder.reservation_id == reservation.id).first()
    layout_copy = copy.deepcopy(reservation.layout_json)
    return {
        "id": reservation.id,
        "user_id": reservation.user_id,
        "username": owner.username if owner else None,
        "area_type": reservation.area_type,
        "room_id": reservation.room_id,
        "room_name": room.name if room else None,
        "room_theme": room.theme if room else None,
        "template_id": reservation.template_id,
        "template_name": template.name if template else None,
        "start_time": reservation.start_time,
        "end_time": reservation.end_time,
        "party_size": reservation.party_size,
        "status": reservation.status,
        "layout_status": reservation.layout_status,
        "layout": layout_copy,
        "layout_json": layout_copy,
        "table_count": reservation.table_count,
        "chair_count": reservation.chair_count,
        "note": reservation.note,
        "merchant_note": reservation.merchant_note,
        "created_at": reservation.created_at,
        "updated_at": reservation.updated_at,
        "layout_order_id": order.id if order else None,
        "order_status": order.status if order else None,
    }


def serialize_order(db: Session, order: LayoutOrder) -> dict[str, Any]:
    reservation = db.get(Reservation, order.reservation_id)
    owner = db.get(User, reservation.user_id) if reservation else None
    room = db.get(Room, reservation.room_id) if reservation and reservation.room_id else None
    layout_copy = copy.deepcopy(order.layout_json)
    return {
        "id": order.id,
        "reservation_id": order.reservation_id,
        "status": order.status,
        "printed_at": order.printed_at,
        "created_at": order.created_at,
        "layout": layout_copy,
        "layout_json": layout_copy,
        "table_count": order.table_count,
        "chair_count": order.chair_count,
        "note": order.note,
        "merchant_note": order.merchant_note,
        "reservation": {
            "id": reservation.id if reservation else order.reservation_id,
            "area_type": reservation.area_type if reservation else None,
            "room_id": reservation.room_id if reservation else None,
            "room_name": room.name if room else None,
            "username": owner.username if owner else None,
            "start_time": reservation.start_time if reservation else None,
            "end_time": reservation.end_time if reservation else None,
            "party_size": reservation.party_size if reservation else None,
            "status": reservation.status if reservation else None,
            "layout_status": reservation.layout_status if reservation else None,
            "note": reservation.note if reservation else "",
        },
    }


def serialize_audit(db: Session, entry: AuditLog) -> dict[str, Any]:
    user = db.get(User, entry.user_id) if entry.user_id else None
    return {
        "id": entry.id,
        "user_id": entry.user_id,
        "username": user.username if user else "系统",
        "action": entry.action,
        "target_type": entry.target_type,
        "target_id": entry.target_id,
        "detail": entry.detail_json or {},
        "created_at": entry.created_at,
    }


def cancel_reservation_by_owner(reservation: Reservation) -> None:
    if reservation.status not in {"draft", "pending_merchant", "needs_adjust"}:
        raise ServiceError("只有草稿、待商家确认或需调整的预约可以由游客取消", status_code=409, code="invalid_status_transition")


def is_editable_by_owner(reservation: Reservation) -> bool:
    return reservation.status in {"draft", "needs_adjust"}


def ensure_merchant_transition(reservation: Reservation, new_status: str) -> None:
    allowed: dict[str, set[str]] = {
        "pending_merchant": {"confirmed", "rejected", "needs_adjust"},
        "needs_adjust": {"rejected"},
        "confirmed": {"completed"},
    }
    if new_status not in allowed.get(reservation.status, set()):
        raise ServiceError(
            f"不能将预约从当前状态“{reservation.status}”变更为“{new_status}”",
            status_code=409,
            code="invalid_status_transition",
        )
