from __future__ import annotations

import json
import math
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from ..auth import require_roles
from ..database import get_db
from ..layout_utils import count_items
from ..models import AuditLog, LayoutOrder, Reservation, Room, RoomTemplate, User, Venue
from ..schemas import (
    HallLayoutUpdate,
    ReservationStatusUpdate,
    RoomCreate,
    RoomTemplateCreate,
    RoomTemplateUpdate,
    RoomUpdate,
)
from ..services import (
    BOOKING_LOCK,
    HOLDING_STATUSES,
    TEMPLATE_STATUSES,
    RESERVATION_STATUSES,
    ServiceError,
    create_layout_order,
    ensure_layout_geometry,
    ensure_merchant_transition,
    get_base_layout,
    get_reservation,
    get_room,
    get_venue,
    hall_usage,
    log_audit,
    now_local,
    room_conflicts,
    serialize_audit,
    serialize_order,
    serialize_reservation,
    serialize_room,
    serialize_template,
)

router = APIRouter(prefix="/api/merchant", tags=["商家工作台"])
TIME_RE_TEXT = r"^(?:[01]\d|2[0-3]):[0-5]\d$"


def _check_hhmm(value: str) -> None:
    import re

    if not re.fullmatch(TIME_RE_TEXT, value or ""):
        raise ServiceError("营业时间格式应为 HH:MM", code="invalid_room_time")


@router.put("/hall/layout", summary="保存大厅基准布局与桌椅库存")
def update_hall_layout(
    payload: HallLayoutUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("merchant")),
) -> dict:
    with BOOKING_LOCK:
        venue = get_venue(db)
        layout = payload.layout.as_dict()
        if not math.isclose(float(layout["width"]), venue.hall_width, abs_tol=0.01) or not math.isclose(
            float(layout["height"]), venue.hall_height, abs_tol=0.01
        ):
            raise ServiceError("大厅基准布局尺寸与当前场地不一致", code="layout_dimension_mismatch")
        ensure_layout_geometry(layout, venue.hall_width, venue.hall_height, "大厅基准布局")
        tables, chairs = count_items(layout)
        if tables > payload.hall_table_stock:
            raise ServiceError(
                f"布局使用了 {tables} 张桌子，超过设置的桌子库存 {payload.hall_table_stock} 张",
                code="stock_below_layout",
            )
        if chairs > payload.hall_chair_stock:
            raise ServiceError(
                f"布局使用了 {chairs} 把椅子，超过设置的椅子库存 {payload.hall_chair_stock} 把",
                code="stock_below_layout",
            )
        now = now_local()
        canonical = {
            "width": venue.hall_width,
            "height": venue.hall_height,
            "items": [{**item, "origin": "base"} for item in layout["items"]],
        }
        base = get_base_layout(db, venue.id)
        base.layout_json = canonical
        base.updated_at = now
        venue.hall_table_stock = payload.hall_table_stock
        venue.hall_chair_stock = payload.hall_chair_stock
        venue.updated_at = now
        log_audit(
            db,
            user.id,
            "hall.layout_updated",
            "venue",
            venue.id,
            {"tables": tables, "chairs": chairs, "table_stock": payload.hall_table_stock, "chair_stock": payload.hall_chair_stock},
        )
        db.commit()
        from .venue import hall_layout_payload

        return hall_layout_payload(db)


@router.get("/rooms", summary="全部包厢（含停用）")
def merchant_rooms(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("merchant")),
) -> list[dict]:
    rows = db.query(Room).order_by(Room.id).all()
    return [serialize_room(db, room) for room in rows]


@router.post("/rooms", summary="新建包厢")
def create_room(
    payload: RoomCreate,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("merchant")),
) -> dict:
    venue = get_venue(db)
    if db.query(Room).filter(Room.name == payload.name).first() is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="已存在同名包厢，请换一个名称")
    now = now_local()
    room = Room(
        venue_id=venue.id,
        name=payload.name,
        capacity=payload.capacity,
        price=payload.price,
        open_time=payload.open_time,
        close_time=payload.close_time,
        description=payload.description,
        width=payload.width,
        height=payload.height,
        theme=payload.theme,
        is_active=True,
        created_at=now,
        updated_at=now,
    )
    db.add(room)
    db.flush()
    log_audit(db, user.id, "room.created", "room", room.id, {"name": room.name, "capacity": room.capacity})
    db.commit()
    return serialize_room(db, room)


@router.put("/rooms/{room_id}", summary="编辑或上下架包厢")
def update_room(
    room_id: int,
    payload: RoomUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("merchant")),
) -> dict:
    with BOOKING_LOCK:
        room = get_room(db, room_id)
        fields = payload.model_dump(exclude_unset=True)
        new_name = fields.get("name") if fields.get("name") is not None else room.name
        new_capacity = fields.get("capacity") if fields.get("capacity") is not None else room.capacity
        new_open = fields.get("open_time") if fields.get("open_time") is not None else room.open_time
        new_close = fields.get("close_time") if fields.get("close_time") is not None else room.close_time
        new_width = fields.get("width") if fields.get("width") is not None else room.width
        new_height = fields.get("height") if fields.get("height") is not None else room.height
        _check_hhmm(new_open)
        _check_hhmm(new_close)
        if new_open >= new_close:
            raise ServiceError("结束营业时间必须晚于开始时间", code="invalid_room_time")
        if new_name != room.name and db.query(Room).filter(Room.name == new_name, Room.id != room.id).first():
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="已存在同名包厢，请换一个名称")
        if new_width != room.width or new_height != room.height:
            has_templates = db.query(RoomTemplate.id).filter(RoomTemplate.room_id == room.id).first() is not None
            has_active = (
                db.query(Reservation.id)
                .filter(Reservation.room_id == room.id, Reservation.status.in_(HOLDING_STATUSES))
                .first()
                is not None
            )
            if has_templates or has_active:
                raise ServiceError(
                    "该包厢已有模板或未结束的预约，不能修改房间尺寸；可新建包厢或保留现有尺寸", status_code=409
                )
        if new_capacity < room.capacity:
            big_template = (
                db.query(RoomTemplate.id)
                .filter(RoomTemplate.room_id == room.id, RoomTemplate.capacity > new_capacity)
                .first()
            )
            big_reservation = (
                db.query(Reservation.id)
                .filter(
                    Reservation.room_id == room.id,
                    Reservation.status.in_(HOLDING_STATUSES),
                    Reservation.party_size > new_capacity,
                )
                .first()
            )
            if big_template is not None or big_reservation is not None:
                raise ServiceError("新容量小于已有模板或进行中预约的人数，无法调整容量", status_code=409)
        if fields.get("is_active") is False and room.is_active:
            active = (
                db.query(Reservation.id)
                .filter(Reservation.room_id == room.id, Reservation.status.in_(HOLDING_STATUSES))
                .first()
            )
            if active is not None:
                raise ServiceError("该包厢还有未结束的预约，请先处理后再停用", status_code=409)
        for key, value in fields.items():
            if value is None and key != "price":
                continue
            setattr(room, key, value)
        room.updated_at = now_local()
        log_audit(db, user.id, "room.updated", "room", room.id, {"name": room.name, "fields": list(fields.keys())})
        db.commit()
        return serialize_room(db, room)


def _template_layout(room: Room, layout: dict, *, require_furniture: bool) -> tuple[dict, tuple[int, int]]:
    if not math.isclose(float(layout["width"]), room.width, abs_tol=0.01) or not math.isclose(
        float(layout["height"]), room.height, abs_tol=0.01
    ):
        raise ServiceError("模板布局尺寸须与所属包厢一致", code="layout_dimension_mismatch")
    ensure_layout_geometry(layout, room.width, room.height, "包厢模板布局")
    tables, chairs = count_items(layout)
    if require_furniture and (tables < 1 or chairs < 1):
        raise ServiceError("模板至少需要一张桌子和一把椅子才能提交审核", code="template_needs_furniture")
    canonical = {
        "width": room.width,
        "height": room.height,
        "items": [{**item, "origin": "template"} for item in layout["items"]],
    }
    return canonical, (tables, chairs)


@router.get("/templates", summary="全部包厢模板与审核状态")
def merchant_templates(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("merchant")),
) -> list[dict]:
    rows = db.query(RoomTemplate).order_by(RoomTemplate.updated_at.desc(), RoomTemplate.id.desc()).all()
    return [serialize_template(db, row) for row in rows]


@router.post("/templates", summary="新建包厢模板草稿")
def create_template(
    payload: RoomTemplateCreate,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("merchant")),
) -> dict:
    room = get_room(db, payload.room_id)
    if payload.capacity > room.capacity:
        raise ServiceError(f"模板容量 {payload.capacity} 超过所属包厢容量 {room.capacity}", code="template_capacity_exceeded")
    canonical, counts = _template_layout(room, payload.layout.as_dict(), require_furniture=False)
    now = now_local()
    template = RoomTemplate(
        room_id=room.id,
        name=payload.name,
        description=payload.description,
        layout_json=canonical,
        capacity=payload.capacity,
        status="draft",
        created_by=user.id,
        created_at=now,
        updated_at=now,
    )
    db.add(template)
    db.flush()
    log_audit(
        db,
        user.id,
        "template.created",
        "template",
        template.id,
        {"name": template.name, "room": room.name, "tables": counts[0], "chairs": counts[1]},
    )
    db.commit()
    return serialize_template(db, template)


@router.put("/templates/{template_id}", summary="编辑草稿/被驳回模板")
def update_template(
    template_id: int,
    payload: RoomTemplateUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("merchant")),
) -> dict:
    template = db.get(RoomTemplate, template_id)
    if template is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="模板不存在")
    if template.status not in {"draft", "rejected"}:
        raise ServiceError("只有草稿或被驳回的模板可以编辑；已提交审核或已上架的模板不可直接修改", status_code=409, code="template_not_editable")
    room = get_room(db, template.room_id)
    fields = payload.model_dump(exclude_unset=True)
    new_capacity = fields.get("capacity") if fields.get("capacity") is not None else template.capacity
    if new_capacity > room.capacity:
        raise ServiceError(f"模板容量 {new_capacity} 超过所属包厢容量 {room.capacity}", code="template_capacity_exceeded")
    layout = fields["layout"] if fields.get("layout") is not None else template.layout_json
    canonical, _ = _template_layout(room, layout, require_furniture=False)
    template.layout_json = canonical
    template.capacity = new_capacity
    if fields.get("name") is not None:
        template.name = fields["name"]
    if fields.get("description") is not None:
        template.description = fields["description"]
    template.updated_at = now_local()
    log_audit(db, user.id, "template.updated", "template", template.id, {"name": template.name, "status": template.status})
    db.commit()
    return serialize_template(db, template)


@router.post("/templates/{template_id}/submit", summary="提交模板给管理员审核")
def submit_template(
    template_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("merchant")),
) -> dict:
    with BOOKING_LOCK:
        template = db.get(RoomTemplate, template_id)
        if template is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="模板不存在")
        if template.status not in {"draft", "rejected"}:
            raise ServiceError("模板当前状态不能提交审核（仅草稿或被驳回可提交）", status_code=409, code="template_not_submittable")
        room = get_room(db, template.room_id)
        if template.capacity > room.capacity:
            raise ServiceError("模板容量超过所属包厢容量，请先修改", code="template_capacity_exceeded")
        canonical, _ = _template_layout(room, template.layout_json, require_furniture=True)
        template.layout_json = canonical
        template.status = "pending_review"
        template.reviewed_by = None
        template.review_note = None
        template.updated_at = now_local()
        log_audit(db, user.id, "template.submitted", "template", template.id, {"name": template.name, "room": room.name})
        db.commit()
        return serialize_template(db, template)


@router.get("/reservations", summary="查看全部预约")
def merchant_reservations(
    status_filter: str | None = Query(default=None, alias="status"),
    area_type: str | None = None,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("merchant")),
) -> list[dict]:
    if status_filter is not None and status_filter not in RESERVATION_STATUSES:
        raise ServiceError("未知的预约状态筛选值", code="invalid_status_filter")
    if area_type is not None and area_type not in {"hall", "room"}:
        raise ServiceError("area_type 只能是 hall 或 room", code="invalid_area_filter")
    query = db.query(Reservation)
    if status_filter:
        query = query.filter(Reservation.status == status_filter)
    if area_type:
        query = query.filter(Reservation.area_type == area_type)
    rows = query.order_by(Reservation.created_at.desc(), Reservation.id.desc()).all()
    return [serialize_reservation(db, row) for row in rows]


def _recheck_confirmation(db: Session, reservation: Reservation) -> None:
    """确认前再次校验当前库存/包厢占用，防止商家改库存或房间后放行冲突预约。"""
    venue = get_venue(db)
    if reservation.area_type == "hall":
        used_tables, used_chairs = hall_usage(db, reservation.start_time, reservation.end_time, exclude_id=reservation.id)
        if used_tables + reservation.table_count > venue.hall_table_stock:
            raise ServiceError(
                f"无法确认：本单需要 {reservation.table_count} 张桌子，同时间其他预约已占用 {used_tables} 张，"
                f"库存仅 {venue.hall_table_stock} 张。请先拒绝或与游客协商调整。",
                status_code=409,
                code="hall_stock_conflict",
            )
        if used_chairs + reservation.chair_count > venue.hall_chair_stock:
            raise ServiceError(
                f"无法确认：本单需要 {reservation.chair_count} 把椅子，同时间其他预约已占用 {used_chairs} 把，"
                f"库存仅 {venue.hall_chair_stock} 把。请先拒绝或与游客协商调整。",
                status_code=409,
                code="hall_stock_conflict",
            )
    else:
        room = get_room(db, reservation.room_id)
        if not room.is_active:
            raise ServiceError("无法确认：该包厢已停用", status_code=409, code="room_inactive")
        if reservation.party_size > room.capacity:
            raise ServiceError("无法确认：预约人数超过包厢当前容量", status_code=409, code="capacity_changed")
        if room_conflicts(db, room.id, reservation.start_time, reservation.end_time, exclude_id=reservation.id):
            raise ServiceError(
                "无法确认：该包厢所选时间段已有其他占用预约，请拒绝或要求游客调整时间。",
                status_code=409,
                code="room_time_conflict",
            )


@router.patch("/reservations/{reservation_id}/status", summary="确认/拒绝/要求调整/完成预约")
def merchant_update_reservation_status(
    reservation_id: int,
    payload: ReservationStatusUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("merchant")),
) -> dict:
    with BOOKING_LOCK:
        reservation = get_reservation(db, reservation_id)
        previous = reservation.status
        new_status = payload.status
        ensure_merchant_transition(reservation, new_status)
        note = payload.note.strip()
        if new_status == "needs_adjust" and not note:
            raise ServiceError("要求游客调整时，请填写具体的调整说明", code="adjust_note_required")
        order_id: int | None = None
        if new_status == "confirmed":
            _recheck_confirmation(db, reservation)
            reservation.status = "confirmed"
            if reservation.area_type == "hall":
                reservation.layout_status = "accepted"
            order = create_layout_order(db, reservation, note or None)
            order_id = order.id
        elif new_status == "needs_adjust":
            reservation.status = "needs_adjust"
            if reservation.area_type == "hall":
                reservation.layout_status = "needs_adjust"
        elif new_status == "rejected":
            reservation.status = "rejected"
        elif new_status == "completed":
            reservation.status = "completed"
        if note:
            reservation.merchant_note = note
        reservation.updated_at = now_local()
        action_map = {
            "confirmed": "reservation.confirmed",
            "needs_adjust": "reservation.needs_adjust",
            "rejected": "reservation.rejected",
            "completed": "reservation.completed",
        }
        detail = {"previous_status": previous, "new_status": new_status, "note": note}
        if order_id is not None:
            detail["order_id"] = order_id
        log_audit(db, user.id, action_map[new_status], "reservation", reservation.id, detail)
        db.commit()
        return serialize_reservation(db, reservation)


@router.get("/layout-orders", summary="工作人员摆放单列表")
def merchant_layout_orders(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("merchant")),
) -> list[dict]:
    rows = db.query(LayoutOrder).order_by(LayoutOrder.created_at.desc(), LayoutOrder.id.desc()).all()
    return [serialize_order(db, order) for order in rows]


@router.get("/layout-orders/{order_id}/export", summary="导出摆放单 JSON")
def export_layout_order(
    order_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("merchant")),
) -> Response:
    order = db.get(LayoutOrder, order_id)
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="摆放单不存在")
    payload = serialize_order(db, order)
    log_audit(
        db,
        user.id,
        "order.exported",
        "layout_order",
        order.id,
        {"reservation_id": order.reservation_id, "tables": order.table_count, "chairs": order.chair_count},
    )
    db.commit()
    body = json.dumps(payload, ensure_ascii=False, indent=2, default=str)
    return Response(
        content=body.encode("utf-8"),
        media_type="application/json",
        headers={
            "Content-Disposition": f'attachment; filename="layout-order-{order.id}.json"',
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post("/layout-orders/{order_id}/printed", summary="登记摆放单已打印")
def mark_layout_order_printed(
    order_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("merchant")),
) -> dict:
    with BOOKING_LOCK:
        order = db.get(LayoutOrder, order_id)
        if order is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="摆放单不存在")
        if order.status == "void":
            raise ServiceError("该摆放单已作废，不能登记打印", status_code=409, code="order_void")
        order.status = "printed"
        order.printed_at = now_local()
        log_audit(
            db,
            user.id,
            "order.printed",
            "layout_order",
            order.id,
            {"reservation_id": order.reservation_id},
        )
        db.commit()
        return serialize_order(db, order)


@router.get("/audit-logs", summary="本场景审计日志")
def merchant_audit_logs(
    action: str | None = None,
    limit: int = Query(default=200, ge=1, le=500),
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("merchant")),
) -> list[dict]:
    prefixes = ("hall.", "room.", "template.", "reservation.", "order.")
    query = db.query(AuditLog).filter(or_(*[AuditLog.action.like(prefix + "%") for prefix in prefixes]))
    if action:
        query = query.filter(AuditLog.action == action)
    rows = query.order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(limit).all()
    return [serialize_audit(db, row) for row in rows]

