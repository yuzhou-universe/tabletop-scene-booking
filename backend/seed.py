"""幂等演示数据：账号、场景、房间、模板、预约、摆放单与审计日志。"""
from __future__ import annotations

import copy
from datetime import date, datetime, time, timedelta

from sqlalchemy.orm import Session

from .auth import hash_password
from .database import SessionLocal
from .layout_utils import count_items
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


def _chair(cid: str, x: float, y: float, origin: str = "base") -> dict:
    return {
        "id": cid,
        "type": "chair",
        "x": x,
        "y": y,
        "width": 36,
        "height": 36,
        "rotation": 0,
        "seats": 1,
        "origin": origin,
    }


def _table(cid: str, kind: str, x: float, y: float, width: float, height: float, seats: int, origin: str = "base") -> dict:
    return {
        "id": cid,
        "type": kind,
        "x": x,
        "y": y,
        "width": width,
        "height": height,
        "rotation": 0,
        "seats": seats,
        "origin": origin,
    }


def base_hall_layout() -> dict:
    items: list[dict] = []
    # 长桌 + 8 把椅子
    items.append(_table("base-long", "table_long", 290, 180, 180, 82, 8))
    for index, x in enumerate((235, 290, 345), 1):
        items.append(_chair(f"base-long-top-{index}", x, 112))
        items.append(_chair(f"base-long-bottom-{index}", x, 248))
    items.append(_chair("base-long-left", 165, 180))
    items.append(_chair("base-long-right", 415, 180))
    # 圆桌 + 4 把椅子
    items.append(_table("base-round", "table_round", 680, 180, 108, 108, 4))
    items.append(_chair("base-round-top", 680, 90))
    items.append(_chair("base-round-bottom", 680, 270))
    items.append(_chair("base-round-left", 578, 180))
    items.append(_chair("base-round-right", 782, 180))
    # 方桌 + 4 把椅子
    items.append(_table("base-square", "table_square", 240, 450, 96, 96, 4))
    items.append(_chair("base-square-top", 240, 370))
    items.append(_chair("base-square-bottom", 240, 530))
    items.append(_chair("base-square-left", 160, 450))
    items.append(_chair("base-square-right", 320, 450))
    return {"width": 960, "height": 620, "items": items}


def hall_plus_demo_layout() -> dict:
    layout = copy.deepcopy(base_hall_layout())
    layout["items"].append(_table("added-demo-round", "table_round", 680, 435, 100, 100, 4, "added"))
    layout["items"].append(_chair("added-demo-chair-1", 680, 350, "added"))
    layout["items"].append(_chair("added-demo-chair-2", 680, 520, "added"))
    return layout


def _round_six_layout() -> dict:
    items = [_table("tpl-r6-table", "table_round", 320, 220, 100, 100, 6, "template")]
    for index, (x, y) in enumerate(((320, 112), (414, 166), (414, 274), (320, 328), (226, 274), (226, 166)), 1):
        items.append(_chair(f"tpl-r6-chair-{index}", x, y, "template"))
    return {"width": 640, "height": 460, "items": items}


def _square_four_layout() -> dict:
    items = [_table("tpl-s4-table", "table_square", 320, 215, 108, 108, 4, "template")]
    for index, (x, y) in enumerate(((320, 132), (436, 215), (320, 298), (204, 215)), 1):
        items.append(_chair(f"tpl-s4-chair-{index}", x, y, "template"))
    return {"width": 640, "height": 460, "items": items}


def _long_eight_layout() -> dict:
    items = [_table("tpl-l8-table", "table_long", 320, 205, 168, 76, 8, "template")]
    index = 0
    for y in (132, 278):
        for x in (260, 300, 340, 380):
            index += 1
            items.append(_chair(f"tpl-l8-chair-{index}", x, y, "template"))
    return {"width": 640, "height": 460, "items": items}


def _double_square_layout() -> dict:
    items = []
    for side, cx in (("a", 185), ("b", 455)):
        items.append(_table(f"tpl-2s-{side}-table", "table_square", cx, 215, 80, 80, 4, "template"))
        for idx, (x, y) in enumerate(((cx, 145), (cx + 68, 215), (cx, 285), (cx - 68, 215)), 1):
            items.append(_chair(f"tpl-2s-{side}-chair-{idx}", x, y, "template"))
    return {"width": 640, "height": 460, "items": items}


def _long_six_layout() -> dict:
    items = [_table("tpl-l6-table", "table_long", 320, 215, 160, 74, 6, "template")]
    idx = 0
    for y in (145, 285):
        for x in (260, 320, 380):
            idx += 1
            items.append(_chair(f"tpl-l6-chair-{idx}", x, y, "template"))
    return {"width": 640, "height": 460, "items": items}


def _at(day_offset: int, hhmm: str) -> datetime:
    hour, minute = (int(part) for part in hhmm.split(":"))
    return datetime.combine(date.today() + timedelta(days=day_offset), time(hour, minute))


def _ago(days: int = 0, hours: int = 0, minutes: int = 0) -> datetime:
    return (datetime.now() - timedelta(days=days, hours=hours, minutes=minutes)).replace(microsecond=0)


def seed_database(db: Session | None = None) -> bool:
    """在空数据库写入演示数据；已存在用户时不做任何修改。返回是否执行了写入。"""
    own_session = db is None
    if db is None:
        db = SessionLocal()
    try:
        if db.query(User).first() is not None:
            return False

        tourist = User(username="tourist", password_hash=hash_password("tourist123"), role="tourist", created_at=_ago(12))
        merchant = User(username="merchant", password_hash=hash_password("merchant123"), role="merchant", created_at=_ago(30))
        admin = User(username="admin", password_hash=hash_password("admin123"), role="admin", created_at=_ago(30))
        db.add_all([tourist, merchant, admin])
        db.flush()

        venue = Venue(
            name="回合桌游社 · 城南店",
            description="一间藏在城市二楼的桌面游戏空间。大厅可以自由布置，三间主题包厢等你入座。",
            address="梧桐路 18 号 · 2F（演示地址）",
            hall_name="主大厅",
            hall_width=960,
            hall_height=620,
            hall_table_stock=6,
            hall_chair_stock=24,
            open_time="10:00",
            close_time="22:00",
            updated_at=_ago(5),
        )
        db.add(venue)
        db.flush()

        base_layout = base_hall_layout()
        db.add(HallBaseLayout(venue_id=venue.id, layout_json=base_layout, updated_at=_ago(5)))

        rooms = [
            Room(
                venue_id=venue.id,
                name="星轨包厢",
                capacity=8,
                price=128,
                open_time="10:00",
                close_time="22:00",
                description="深蓝星图地毯与环形灯带，适合推理本、轻科幻与小型生日局。",
                width=640,
                height=460,
                theme="starlight",
                created_at=_ago(20),
            ),
            Room(
                venue_id=venue.id,
                name="林间木屋",
                capacity=6,
                price=98,
                open_time="10:00",
                close_time="22:00",
                description="暖木色墙面和绿意窗景，适合朋友小聚、轻策与德式桌游。",
                width=640,
                height=460,
                theme="forest",
                created_at=_ago(20),
            ),
            Room(
                venue_id=venue.id,
                name="龙巢地窖",
                capacity=10,
                price=168,
                open_time="10:00",
                close_time="22:00",
                description="拱顶砖墙与暖红烛光，长桌跑团和大型聚会的主场。",
                width=640,
                height=460,
                theme="ember",
                created_at=_ago(20),
            ),
        ]
        db.add_all(rooms)
        db.flush()

        templates = [
            RoomTemplate(
                room_id=rooms[0].id,
                name="星轨圆桌",
                description="六人围坐的经典圆桌，视线和桌面都刚好。",
                layout_json=_round_six_layout(),
                capacity=6,
                status="published",
                created_by=merchant.id,
                reviewed_by=admin.id,
                review_note="布局清晰，审核通过。",
                created_at=_ago(10, 2),
                updated_at=_ago(9, 3),
            ),
            RoomTemplate(
                room_id=rooms[1].id,
                name="林间方桌",
                description="四人方桌，适合一局刚刚好的轻策游戏。",
                layout_json=_square_four_layout(),
                capacity=4,
                status="published",
                created_by=merchant.id,
                reviewed_by=admin.id,
                review_note="审核通过，座位间距合理。",
                created_at=_ago(10, 1),
                updated_at=_ago(9, 2),
            ),
            RoomTemplate(
                room_id=rooms[2].id,
                name="龙巢长桌",
                description="八人长桌，为跑团与大型聚会留出充足桌面。",
                layout_json=_long_eight_layout(),
                capacity=8,
                status="published",
                created_by=merchant.id,
                reviewed_by=admin.id,
                review_note="审核通过，适合跑团。",
                created_at=_ago(8, 3),
                updated_at=_ago(7, 2),
            ),
            RoomTemplate(
                room_id=rooms[2].id,
                name="龙巢 · 双桌战术",
                description="两张方桌分开布置，适合兵棋与双桌对抗。",
                layout_json=_double_square_layout(),
                capacity=8,
                status="pending_review",
                created_by=merchant.id,
                created_at=_ago(1, 4),
                updated_at=_ago(1, 2),
            ),
            RoomTemplate(
                room_id=rooms[1].id,
                name="林间 · 长桌切磋",
                description="六人长桌方案，等待补充活动说明。",
                layout_json=_long_six_layout(),
                capacity=6,
                status="rejected",
                created_by=merchant.id,
                reviewed_by=admin.id,
                review_note="请补充说明长桌在木屋内的通行空间安排后重新提交。",
                created_at=_ago(4, 5),
                updated_at=_ago(3, 4),
            ),
        ]
        db.add_all(templates)
        db.flush()

        reservations: list[Reservation] = []

        r1 = Reservation(
            user_id=tourist.id,
            venue_id=venue.id,
            area_type="hall",
            start_time=_at(1, "18:00"),
            end_time=_at(1, "20:00"),
            party_size=10,
            status="pending_merchant",
            layout_status="pending",
            layout_json=hall_plus_demo_layout(),
            table_count=4,
            chair_count=18,
            note="想在大厅办一场轻量新手局，希望加一张圆桌和两把椅子。",
            created_at=_ago(0, 4),
            updated_at=_ago(0, 4),
        )
        r2 = Reservation(
            user_id=tourist.id,
            venue_id=venue.id,
            area_type="hall",
            start_time=_at(2, "15:00"),
            end_time=_at(2, "17:00"),
            party_size=8,
            status="confirmed",
            layout_status="accepted",
            layout_json=copy.deepcopy(base_layout),
            table_count=3,
            chair_count=16,
            note="朋友生日局，按基准布局就好。",
            merchant_note="已确认，工作人员会提前半小时布置。",
            created_at=_ago(2, 3),
            updated_at=_ago(1, 5),
        )
        r3 = Reservation(
            user_id=tourist.id,
            venue_id=venue.id,
            area_type="hall",
            start_time=_at(3, "14:00"),
            end_time=_at(3, "16:00"),
            party_size=12,
            status="needs_adjust",
            layout_status="needs_adjust",
            layout_json=copy.deepcopy(base_layout),
            table_count=3,
            chair_count=16,
            note="想体验长桌合作游戏。",
            merchant_note="当天 14:00 大厅有固定活动，请把开始时间调整到 18:00，并补充是否需要投影。",
            created_at=_ago(2, 1),
            updated_at=_ago(1, 3),
        )
        r4 = Reservation(
            user_id=tourist.id,
            venue_id=venue.id,
            area_type="room",
            room_id=rooms[0].id,
            template_id=templates[0].id,
            start_time=_at(1, "14:00"),
            end_time=_at(1, "16:00"),
            party_size=6,
            status="pending_merchant",
            layout_json=copy.deepcopy(templates[0].layout_json),
            table_count=1,
            chair_count=6,
            note="第一次玩推理本，希望六人围坐。",
            created_at=_ago(0, 5),
            updated_at=_ago(0, 5),
        )
        r5 = Reservation(
            user_id=tourist.id,
            venue_id=venue.id,
            area_type="room",
            room_id=rooms[1].id,
            template_id=templates[1].id,
            start_time=_at(2, "19:00"),
            end_time=_at(2, "21:00"),
            party_size=4,
            status="confirmed",
            layout_json=copy.deepcopy(templates[1].layout_json),
            table_count=1,
            chair_count=4,
            note="四人轻松局。",
            merchant_note="已备好茶水和《卡坦岛》。",
            created_at=_ago(2, 5),
            updated_at=_ago(1, 2),
        )
        r6 = Reservation(
            user_id=tourist.id,
            venue_id=venue.id,
            area_type="room",
            room_id=rooms[0].id,
            template_id=templates[0].id,
            start_time=_at(-3, "18:00"),
            end_time=_at(-3, "20:00"),
            party_size=5,
            status="completed",
            layout_json=copy.deepcopy(templates[0].layout_json),
            table_count=1,
            chair_count=6,
            note="已经结束的星轨夜场。",
            created_at=_ago(5, 1),
            updated_at=_ago(3, 3),
        )
        r7 = Reservation(
            user_id=tourist.id,
            venue_id=venue.id,
            area_type="room",
            room_id=rooms[1].id,
            template_id=templates[1].id,
            start_time=_at(4, "12:00"),
            end_time=_at(4, "14:00"),
            party_size=4,
            status="cancelled",
            layout_json=copy.deepcopy(templates[1].layout_json),
            table_count=1,
            chair_count=4,
            note="时间有变，先取消。",
            created_at=_ago(1, 6),
            updated_at=_ago(0, 8),
        )
        r8 = Reservation(
            user_id=tourist.id,
            venue_id=venue.id,
            area_type="hall",
            start_time=_at(5, "11:00"),
            end_time=_at(5, "13:00"),
            party_size=6,
            status="rejected",
            layout_status="pending",
            layout_json=copy.deepcopy(base_layout),
            table_count=3,
            chair_count=16,
            note="想包场看比赛。",
            merchant_note="该时段大厅有固定主题活动，暂时无法接待，欢迎改约其他时间。",
            created_at=_ago(2, 7),
            updated_at=_ago(1, 7),
        )
        r9 = Reservation(
            user_id=tourist.id,
            venue_id=venue.id,
            area_type="room",
            room_id=rooms[2].id,
            template_id=templates[2].id,
            start_time=_at(3, "16:00"),
            end_time=_at(3, "18:00"),
            party_size=8,
            status="pending_merchant",
            layout_json=copy.deepcopy(templates[2].layout_json),
            table_count=1,
            chair_count=8,
            note="龙与地下城长团，希望八人长桌。",
            created_at=_ago(0, 2),
            updated_at=_ago(0, 2),
        )
        reservations = [r1, r2, r3, r4, r5, r6, r7, r8, r9]
        db.add_all(reservations)
        db.flush()

        # 已确认的大厅/包厢预约 → 工作人员摆放单
        db.add_all(
            [
                LayoutOrder(
                    reservation_id=r2.id,
                    layout_json=copy.deepcopy(r2.layout_json),
                    table_count=r2.table_count,
                    chair_count=r2.chair_count,
                    note=r2.note,
                    merchant_note=r2.merchant_note,
                    status="ready",
                    created_at=_ago(1, 5),
                ),
                LayoutOrder(
                    reservation_id=r5.id,
                    layout_json=copy.deepcopy(r5.layout_json),
                    table_count=r5.table_count,
                    chair_count=r5.chair_count,
                    note=r5.note,
                    merchant_note=r5.merchant_note,
                    status="printed",
                    printed_at=_ago(0, 6),
                    created_at=_ago(1, 2),
                ),
            ]
        )

        audit_rows = [
            (merchant.id, "hall.layout_updated", "venue", venue.id, {"tables": 3, "chairs": 16, "stock": [6, 24]}, _ago(5, 2)),
            (merchant.id, "template.created", "template", templates[0].id, {"name": templates[0].name, "room": rooms[0].name}, _ago(10, 2)),
            (admin.id, "template.published", "template", templates[0].id, {"name": templates[0].name}, _ago(9, 3)),
            (merchant.id, "template.created", "template", templates[1].id, {"name": templates[1].name, "room": rooms[1].name}, _ago(10, 1)),
            (admin.id, "template.published", "template", templates[1].id, {"name": templates[1].name}, _ago(9, 2)),
            (merchant.id, "template.submitted", "template", templates[2].id, {"name": templates[2].name}, _ago(7, 5)),
            (admin.id, "template.published", "template", templates[2].id, {"name": templates[2].name}, _ago(7, 2)),
            (merchant.id, "template.submitted", "template", templates[3].id, {"name": templates[3].name}, _ago(1, 2)),
            (admin.id, "template.rejected", "template", templates[4].id, {"name": templates[4].name, "note": templates[4].review_note}, _ago(3, 4)),
            (tourist.id, "reservation.created", "reservation", r2.id, {"area_type": "hall", "tables": 3, "chairs": 16}, _ago(2, 3)),
            (merchant.id, "reservation.confirmed", "reservation", r2.id, {"area_type": "hall", "order_id": 1}, _ago(1, 5)),
            (tourist.id, "reservation.created", "reservation", r4.id, {"area_type": "room", "room": rooms[0].name, "template": templates[0].name}, _ago(0, 5)),
            (tourist.id, "reservation.created", "reservation", r1.id, {"area_type": "hall", "tables": 4, "chairs": 18}, _ago(0, 4)),
            (merchant.id, "reservation.needs_adjust", "reservation", r3.id, {"note": r3.merchant_note}, _ago(1, 3)),
            (merchant.id, "reservation.rejected", "reservation", r8.id, {"note": r8.merchant_note}, _ago(1, 7)),
            (tourist.id, "reservation.cancelled", "reservation", r7.id, {"previous_status": "pending_merchant"}, _ago(0, 8)),
        ]
        for actor_id, action, target_type, target_id, detail, created_at in audit_rows:
            db.add(
                AuditLog(
                    user_id=actor_id,
                    action=action,
                    target_type=target_type,
                    target_id=target_id,
                    detail_json=detail,
                    created_at=created_at,
                )
            )
        db.commit()
        return True
    except Exception:
        db.rollback()
        raise
    finally:
        if own_session:
            db.close()


if __name__ == "__main__":
    created = seed_database()
    print("演示数据已写入。" if created else "数据库已有数据，跳过 seed。")

