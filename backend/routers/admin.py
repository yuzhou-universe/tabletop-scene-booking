from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..auth import require_roles
from ..database import get_db
from ..layout_utils import count_items
from ..models import AuditLog, LayoutOrder, Reservation, Room, RoomTemplate, User
from ..schemas import AdminReservationStatusUpdate, TemplateReviewRequest
from ..services import (
    BOOKING_LOCK,
    RESERVATION_STATUSES,
    ROLES,
    TEMPLATE_STATUSES,
    ServiceError,
    get_reservation,
    get_room,
    log_audit,
    now_local,
    serialize_audit,
    serialize_reservation,
    serialize_template,
)

router = APIRouter(prefix="/api/admin", tags=["管理员后台"])


@router.get("/users", summary="全部用户")
def admin_users(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("admin")),
) -> list[dict]:
    counts = dict(
        db.query(Reservation.user_id, func.count(Reservation.id)).group_by(Reservation.user_id).all()
    )
    rows = db.query(User).order_by(User.id).all()
    return [
        {
            "id": user.id,
            "username": user.username,
            "role": user.role,
            "created_at": user.created_at,
            "reservation_count": int(counts.get(user.id, 0)),
        }
        for user in rows
    ]


@router.get("/templates", summary="全部模板（审核队列）")
def admin_templates(
    status_filter: str | None = Query(default=None, alias="status"),
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("admin")),
) -> list[dict]:
    if status_filter is not None and status_filter not in TEMPLATE_STATUSES:
        raise ServiceError("未知的模板状态筛选值", code="invalid_status_filter")
    query = db.query(RoomTemplate)
    if status_filter:
        query = query.filter(RoomTemplate.status == status_filter)
    rows = query.order_by(RoomTemplate.updated_at.desc(), RoomTemplate.id.desc()).all()
    return [serialize_template(db, row) for row in rows]


@router.post("/templates/{template_id}/review", summary="审核商家提交的模板")
def review_template(
    template_id: int,
    payload: TemplateReviewRequest,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin")),
) -> dict:
    with BOOKING_LOCK:
        template = db.get(RoomTemplate, template_id)
        if template is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="模板不存在")
        if template.status != "pending_review":
            raise ServiceError("只能审核处于“待审核”状态的模板", status_code=409, code="template_not_pending_review")
        if payload.status == "published":
            room = get_room(db, template.room_id)
            if template.capacity > room.capacity:
                raise ServiceError("模板容量超过所属包厢容量，不能上架", status_code=409, code="template_capacity_exceeded")
            tables, chairs = count_items(template.layout_json)
            if tables < 1 or chairs < 1:
                raise ServiceError("模板缺少桌椅，不能上架", status_code=409, code="template_needs_furniture")
        template.status = payload.status
        template.reviewed_by = user.id
        template.review_note = payload.note.strip() or ("审核通过" if payload.status == "published" else "")
        template.updated_at = now_local()
        log_audit(
            db,
            user.id,
            "template.published" if payload.status == "published" else "template.rejected",
            "template",
            template.id,
            {"name": template.name, "note": template.review_note},
        )
        db.commit()
        return serialize_template(db, template)


@router.get("/reservations", summary="全部预约")
def admin_reservations(
    status_filter: str | None = Query(default=None, alias="status"),
    area_type: str | None = None,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("admin")),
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


@router.patch("/reservations/{reservation_id}/status", summary="管理员处理异常预约")
def admin_update_reservation_status(
    reservation_id: int,
    payload: AdminReservationStatusUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin")),
) -> dict:
    with BOOKING_LOCK:
        reservation = get_reservation(db, reservation_id)
        previous = reservation.status
        new_status = payload.status
        if new_status == "completed":
            if previous != "confirmed":
                raise ServiceError("只有已确认的预约可以标记为已完成", status_code=409, code="invalid_status_transition")
        elif new_status == "rejected":
            if previous not in {"pending_merchant", "needs_adjust"}:
                raise ServiceError("只有待确认或需调整的预约可以驳回", status_code=409, code="invalid_status_transition")
        elif new_status == "cancelled":
            if previous not in {"draft", "pending_merchant", "confirmed", "needs_adjust"}:
                raise ServiceError("该预约已处于终态，不能再次取消", status_code=409, code="invalid_status_transition")
        note = payload.note.strip()
        reservation.status = new_status
        reservation.updated_at = now_local()
        if note:
            reservation.merchant_note = f"[管理员] {note}"
        if new_status in {"cancelled", "rejected"}:
            order = db.query(LayoutOrder).filter(LayoutOrder.reservation_id == reservation.id).first()
            if order is not None:
                order.status = "void"
        action_map = {
            "cancelled": "admin.reservation_cancelled",
            "rejected": "admin.reservation_rejected",
            "completed": "admin.reservation_completed",
        }
        log_audit(
            db,
            user.id,
            action_map[new_status],
            "reservation",
            reservation.id,
            {"previous_status": previous, "new_status": new_status, "note": note},
        )
        db.commit()
        return serialize_reservation(db, reservation)


@router.get("/audit-logs", summary="全部审计日志")
def admin_audit_logs(
    action: str | None = None,
    user_id: int | None = None,
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("admin")),
) -> list[dict]:
    query = db.query(AuditLog)
    if action:
        query = query.filter(AuditLog.action == action)
    if user_id is not None:
        query = query.filter(AuditLog.user_id == user_id)
    rows = (
        query.order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [serialize_audit(db, row) for row in rows]


@router.get("/stats", summary="后台统计")
def admin_stats(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("admin")),
) -> dict:
    now = now_local()
    by_role = dict(db.query(User.role, func.count(User.id)).group_by(User.role).all())
    by_res_status = dict(db.query(Reservation.status, func.count(Reservation.id)).group_by(Reservation.status).all())
    by_area = dict(db.query(Reservation.area_type, func.count(Reservation.id)).group_by(Reservation.area_type).all())
    by_template_status = dict(
        db.query(RoomTemplate.status, func.count(RoomTemplate.id)).group_by(RoomTemplate.status).all()
    )
    upcoming_confirmed = (
        db.query(func.count(Reservation.id))
        .filter(Reservation.status == "confirmed", Reservation.start_time > now)
        .scalar()
    )
    rooms = db.query(Room).order_by(Room.id).all()
    popularity = []
    for room in rooms:
        used = (
            db.query(func.count(Reservation.id))
            .filter(
                Reservation.room_id == room.id,
                Reservation.status.in_(["confirmed", "completed"]),
            )
            .scalar()
        )
        popularity.append(
            {
                "room_id": room.id,
                "name": room.name,
                "theme": room.theme,
                "count": int(used or 0),
            }
        )
    popularity.sort(key=lambda item: (-item["count"], item["room_id"]))
    total_users = int(db.query(func.count(User.id)).scalar() or 0)
    total_reservations = int(db.query(func.count(Reservation.id)).scalar() or 0)
    total_templates = int(db.query(func.count(RoomTemplate.id)).scalar() or 0)
    return {
        "generated_at": now,
        "users": {
            "total": total_users,
            "by_role": {role: int(by_role.get(role, 0)) for role in ROLES},
        },
        "reservations": {
            "total": total_reservations,
            "by_status": {name: int(by_res_status.get(name, 0)) for name in RESERVATION_STATUSES},
            "by_area": {"hall": int(by_area.get("hall", 0)), "room": int(by_area.get("room", 0))},
            "upcoming_confirmed": int(upcoming_confirmed or 0),
        },
        "templates": {
            "total": total_templates,
            "by_status": {name: int(by_template_status.get(name, 0)) for name in TEMPLATE_STATUSES},
        },
        "rooms": {
            "total": len(rooms),
            "active": sum(1 for room in rooms if room.is_active),
        },
        "room_popularity": popularity,
    }

