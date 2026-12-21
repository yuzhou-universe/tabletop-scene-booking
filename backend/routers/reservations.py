from __future__ import annotations

import copy

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import LayoutOrder, Reservation, User
from ..schemas import ReservationCreate, ReservationUpdate
from ..services import (
    BOOKING_LOCK,
    ServiceError,
    cancel_reservation_by_owner,
    get_reservation,
    get_venue,
    is_editable_by_owner,
    log_audit,
    now_local,
    serialize_order,
    serialize_reservation,
    validate_reservation_data,
)

router = APIRouter(prefix="/api/reservations", tags=["游客预约"])


def _visible_reservation(db: Session, reservation_id: int, user: User) -> Reservation:
    reservation = get_reservation(db, reservation_id)
    if user.role == "tourist" and reservation.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="无权访问其他游客的预约")
    if user.role not in {"tourist", "merchant", "admin"}:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="无权访问该预约")
    return reservation


@router.post("", summary="提交预约或保存草稿")
def create_reservation(
    payload: ReservationCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    if user.role != "tourist":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="只有游客账号可以提交预约")
    with BOOKING_LOCK:
        venue = get_venue(db)
        validated = validate_reservation_data(
            db,
            venue=venue,
            area_type=payload.area_type,
            room_id=payload.room_id,
            template_id=payload.template_id,
            start_time=payload.start_time,
            end_time=payload.end_time,
            party_size=payload.party_size,
            layout=payload.layout.as_dict() if payload.layout is not None else None,
            save_as_draft=payload.save_as_draft,
        )
        room = validated["room"]
        template = validated["template"]
        reservation = Reservation(
            user_id=user.id,
            venue_id=venue.id,
            area_type=payload.area_type,
            room_id=room.id if room is not None else None,
            template_id=template.id if template is not None else None,
            start_time=payload.start_time,
            end_time=payload.end_time,
            party_size=payload.party_size,
            status="draft" if payload.save_as_draft else "pending_merchant",
            layout_status="pending" if payload.area_type == "hall" else None,
            layout_json=validated["layout"],
            table_count=validated["table_count"],
            chair_count=validated["chair_count"],
            note=payload.note,
            created_at=now_local(),
            updated_at=now_local(),
        )
        db.add(reservation)
        db.flush()
        log_audit(
            db,
            user.id,
            "reservation.draft_saved" if payload.save_as_draft else "reservation.created",
            "reservation",
            reservation.id,
            {
                "area_type": reservation.area_type,
                "room_id": reservation.room_id,
                "room_name": room.name if room else None,
                "template_id": reservation.template_id,
                "template_name": template.name if template else None,
                "tables": reservation.table_count,
                "chairs": reservation.chair_count,
                "start_time": reservation.start_time.isoformat(),
                "end_time": reservation.end_time.isoformat(),
            },
        )
        db.commit()
        return serialize_reservation(db, reservation)


@router.get("/my", summary="我的预约")
def my_reservations(db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> list[dict]:
    rows = (
        db.query(Reservation)
        .filter(Reservation.user_id == user.id)
        .order_by(Reservation.created_at.desc(), Reservation.id.desc())
        .all()
    )
    return [serialize_reservation(db, row) for row in rows]


@router.get("/{reservation_id}", summary="预约详情")
def reservation_detail(
    reservation_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    return serialize_reservation(db, _visible_reservation(db, reservation_id, user))


@router.patch("/{reservation_id}", summary="修改草稿/需调整预约并重新提交")
def update_reservation(
    reservation_id: int,
    payload: ReservationUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    with BOOKING_LOCK:
        reservation = get_reservation(db, reservation_id)
        if reservation.user_id != user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="只有预约人本人可以修改该预约")
        if user.role != "tourist":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="只有游客账号可以修改预约")
        if not is_editable_by_owner(reservation):
            raise ServiceError(
                "只有草稿或“需调整”的预约可以修改并重新提交", status_code=409, code="reservation_not_editable"
            )
        fields = payload.model_dump(exclude_unset=True)
        start_time = fields.get("start_time") or reservation.start_time
        end_time = fields.get("end_time") or reservation.end_time
        party_size = fields.get("party_size") or reservation.party_size
        note = fields["note"] if fields.get("note") is not None else reservation.note
        area_type = reservation.area_type
        template_id = (
            fields.get("template_id", reservation.template_id) if area_type == "room" else None
        )
        layout = fields.get("layout") if fields.get("layout") is not None else copy.deepcopy(reservation.layout_json)
        save_as_draft = bool(payload.save_as_draft)
        venue = get_venue(db)
        validated = validate_reservation_data(
            db,
            venue=venue,
            area_type=area_type,
            room_id=reservation.room_id,
            template_id=template_id,
            start_time=start_time,
            end_time=end_time,
            party_size=party_size,
            layout=layout,
            exclude_id=reservation.id,
            save_as_draft=save_as_draft,
        )
        previous_status = reservation.status
        room = validated["room"]
        template = validated["template"]
        reservation.start_time = start_time
        reservation.end_time = end_time
        reservation.party_size = party_size
        reservation.note = note
        reservation.template_id = template.id if template is not None else None
        reservation.layout_json = validated["layout"]
        reservation.table_count = validated["table_count"]
        reservation.chair_count = validated["chair_count"]
        reservation.status = "draft" if save_as_draft else "pending_merchant"
        if area_type == "hall":
            reservation.layout_status = "pending"
        reservation.merchant_note = None
        reservation.updated_at = now_local()
        action = "reservation.draft_saved" if save_as_draft else (
            "reservation.resubmitted" if previous_status == "needs_adjust" else "reservation.updated"
        )
        log_audit(
            db,
            user.id,
            action,
            "reservation",
            reservation.id,
            {
                "previous_status": previous_status,
                "new_status": reservation.status,
                "area_type": area_type,
                "room_id": reservation.room_id,
                "room_name": room.name if room else None,
                "template_id": reservation.template_id,
                "tables": reservation.table_count,
                "chairs": reservation.chair_count,
                "start_time": start_time.isoformat(),
                "end_time": end_time.isoformat(),
            },
        )
        db.commit()
        return serialize_reservation(db, reservation)


@router.post("/{reservation_id}/cancel", summary="取消自己的草稿/待确认预约")
def cancel_reservation(
    reservation_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    with BOOKING_LOCK:
        reservation = get_reservation(db, reservation_id)
        if reservation.user_id != user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="只有预约人本人可以取消该预约")
        cancel_reservation_by_owner(reservation)
        previous = reservation.status
        reservation.status = "cancelled"
        reservation.updated_at = now_local()
        log_audit(
            db,
            user.id,
            "reservation.cancelled",
            "reservation",
            reservation.id,
            {"previous_status": previous, "area_type": reservation.area_type},
        )
        db.commit()
        return serialize_reservation(db, reservation)


@router.get("/{reservation_id}/layout-order", summary="查看工作人员摆放单")
def layout_order(
    reservation_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    _visible_reservation(db, reservation_id, user)
    order = db.query(LayoutOrder).filter(LayoutOrder.reservation_id == reservation_id).first()
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="该预约尚未生成摆放单（商家确认后生成）")
    return serialize_order(db, order)

