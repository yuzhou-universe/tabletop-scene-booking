from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..layout_utils import count_items
from ..models import Room, RoomTemplate, User
from ..services import (
    get_base_layout,
    get_room,
    get_venue,
    serialize_room,
    serialize_template,
)

router = APIRouter(prefix="/api", tags=["场地与包厢"])


@router.get("/public/overview", summary="公开首页概览（无需登录）")
def public_overview(db: Session = Depends(get_db)) -> dict:
    """仅返回首页可公开展示的场景、包厢和已上架模板，不包含任何用户数据。"""
    venue = get_venue(db)
    base = get_base_layout(db, venue.id)
    active_rooms = (
        db.query(Room)
        .filter(Room.venue_id == venue.id, Room.is_active.is_(True))
        .order_by(Room.id)
        .all()
    )
    room_ids = [room.id for room in active_rooms]
    templates = []
    if room_ids:
        templates = (
            db.query(RoomTemplate)
            .filter(RoomTemplate.room_id.in_(room_ids), RoomTemplate.status == "published")
            .order_by(RoomTemplate.updated_at.desc(), RoomTemplate.id.desc())
            .all()
        )
    tables, chairs = count_items(base.layout_json)
    return {
        "id": venue.id,
        "name": venue.name,
        "description": venue.description,
        "address": venue.address,
        "hall_name": venue.hall_name,
        "hall_width": venue.hall_width,
        "hall_height": venue.hall_height,
        "hall_table_stock": venue.hall_table_stock,
        "hall_chair_stock": venue.hall_chair_stock,
        "hall_base_table_count": tables,
        "hall_base_chair_count": chairs,
        "base_layout": base.layout_json,
        "open_time": venue.open_time,
        "close_time": venue.close_time,
        "rooms": [serialize_room(db, room) for room in active_rooms],
        "templates": [serialize_template(db, template) for template in templates],
    }


def hall_layout_payload(db: Session) -> dict:
    venue = get_venue(db)
    base = get_base_layout(db, venue.id)
    layout = base.layout_json
    return {
        "venue_id": venue.id,
        "hall_name": venue.hall_name,
        "width": venue.hall_width,
        "height": venue.hall_height,
        "hall_table_stock": venue.hall_table_stock,
        "hall_chair_stock": venue.hall_chair_stock,
        "open_time": venue.open_time,
        "close_time": venue.close_time,
        "layout": layout,
        "layout_json": layout,
        "base_layout": layout,
        "updated_at": base.updated_at,
    }


@router.get("/venue", summary="场景、大厅配置与包厢列表")
def venue_overview(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict:
    venue = get_venue(db)
    base = get_base_layout(db, venue.id)
    rooms = (
        db.query(Room)
        .filter(Room.venue_id == venue.id, Room.is_active.is_(True))
        .order_by(Room.id)
        .all()
    )
    layout = base.layout_json
    return {
        "id": venue.id,
        "name": venue.name,
        "description": venue.description,
        "address": venue.address,
        "hall_name": venue.hall_name,
        "hall_width": venue.hall_width,
        "hall_height": venue.hall_height,
        "hall_table_stock": venue.hall_table_stock,
        "hall_chair_stock": venue.hall_chair_stock,
        "open_time": venue.open_time,
        "close_time": venue.close_time,
        "layout": layout,
        "layout_json": layout,
        "base_layout": layout,
        "updated_at": base.updated_at,
        "rooms": [serialize_room(db, room) for room in rooms],
    }


@router.get("/hall/layout", summary="大厅基准布局与库存")
def hall_layout(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict:
    return hall_layout_payload(db)


@router.get("/rooms", summary="可预约包厢列表")
def rooms(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> list[dict]:
    rows = db.query(Room).filter(Room.is_active.is_(True)).order_by(Room.id).all()
    return [serialize_room(db, room) for room in rows]


@router.get("/rooms/{room_id}", summary="包厢详情")
def room_detail(room_id: int, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict:
    room = get_room(db, room_id)
    if not room.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="包厢不存在或暂未开放")
    return serialize_room(db, room)


@router.get("/rooms/{room_id}/templates", summary="包厢已上架模板")
def room_templates(room_id: int, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> list[dict]:
    room = get_room(db, room_id)
    if not room.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="包厢不存在或暂未开放")
    rows = (
        db.query(RoomTemplate)
        .filter(RoomTemplate.room_id == room.id, RoomTemplate.status == "published")
        .order_by(RoomTemplate.updated_at.desc(), RoomTemplate.id.desc())
        .all()
    )
    return [serialize_template(db, tpl) for tpl in rows]
