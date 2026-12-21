"""包厢模板快照、时段冲突与模板审核状态机的核心后端测试。"""
from __future__ import annotations

from copy import deepcopy

from backend.tests.helpers import (
    first_room_by_name,
    future_day,
    published_template,
    room_booking,
    room_layout,
    template_payload,
)


def _room(client, headers, name):
    for room in first_room_by_name(client, headers).values():
        if room["name"] == name:
            return room
    raise AssertionError(f"找不到房间：{name}")


def test_room_template_snapshot_and_conflict_rules(client, tourist_headers, merchant_headers):
    room = _room(client, tourist_headers, "星轨包厢")
    template = published_template(client, tourist_headers, room["id"])
    day = future_day(40)

    # 同时提交的 layout 必须被忽略：已上架模板快照才是权威布局
    forged = room_layout(room)
    forged["items"] = forged["items"][:1]
    response = client.post(
        "/api/reservations",
        headers=tourist_headers,
        json=room_booking(room["id"], day, "14:00", "16:00", party=3, template_id=template["id"], layout=forged, note="模板快照测试"),
    )
    assert response.status_code == 200, response.text
    booking = response.json()
    assert booking["status"] == "pending_merchant" and booking["area_type"] == "room"
    assert booking["template_id"] == template["id"] and booking["template_name"] == template["name"]
    assert booking["layout"]["items"] == template["layout"]["items"]
    assert booking["table_count"] == template["table_count"] and booking["chair_count"] == template["chair_count"]
    assert len(booking["layout"]["items"]) == 7  # 星轨圆桌：一桌六椅

    # 同一包厢，只要时段有交集就拒绝
    conflict = client.post(
        "/api/reservations",
        headers=tourist_headers,
        json=room_booking(room["id"], day, "15:00", "17:00", party=2, template_id=template["id"]),
    )
    assert conflict.status_code == 409, conflict.text
    assert conflict.json()["code"] == "room_time_conflict"
    assert "包厢时间冲突" in conflict.json()["detail"]

    # 首尾相接不重叠，可以预约
    adjacent = client.post(
        "/api/reservations",
        headers=tourist_headers,
        json=room_booking(room["id"], day, "16:00", "18:00", party=2, template_id=template["id"]),
    )
    assert adjacent.status_code == 200, adjacent.text
    assert adjacent.json()["id"] != booking["id"]

    # 未上架模板（演示数据中有一条 pending_review）不能预约
    merchant_templates = client.get("/api/merchant/templates", headers=merchant_headers).json()
    pending = next(t for t in merchant_templates if t["status"] == "pending_review")
    blocked = client.post(
        "/api/reservations",
        headers=tourist_headers,
        json=room_booking(pending["room_id"], future_day(41), template_id=pending["id"], party=2),
    )
    assert blocked.status_code == 422, blocked.text
    assert blocked.json()["code"] == "template_not_published"

    # 张冠李戴：拿着星轨包厢的模板去订另一个包厢
    other_room = _room(client, tourist_headers, "林间木屋")
    mismatch = client.post(
        "/api/reservations",
        headers=tourist_headers,
        json=room_booking(other_room["id"], future_day(41), template_id=template["id"], party=2),
    )
    assert mismatch.status_code == 422 and mismatch.json()["code"] == "template_room_mismatch"

    # 超过包厢容量
    too_many = client.post(
        "/api/reservations",
        headers=tourist_headers,
        json=room_booking(room["id"], future_day(41), template_id=template["id"], party=room["capacity"] + 1),
    )
    assert too_many.status_code == 422 and too_many.json()["code"] == "party_size_exceeds_capacity"


def test_custom_room_layout_is_saved_as_custom_snapshot(client, tourist_headers):
    room = _room(client, tourist_headers, "林间木屋")
    day = future_day(42)
    layout = room_layout(room)
    layout["items"][0]["origin"] = "template"  # 伪造来源，服务端必须重算
    layout["items"][1]["origin"] = "base"
    response = client.post(
        "/api/reservations",
        headers=tourist_headers,
        json=room_booking(room["id"], day, "10:00", "12:00", party=3, layout=layout, note="自行定制一桌一椅"),
    )
    assert response.status_code == 200, response.text
    booking = response.json()
    assert booking["status"] == "pending_merchant" and booking["template_id"] is None
    assert booking["layout"]["width"] == room["width"] and booking["layout"]["height"] == room["height"]
    assert all(item["origin"] == "custom" for item in booking["layout"]["items"])
    assert booking["table_count"] == 1 and booking["chair_count"] == 1
    assert [item["id"] for item in booking["layout"]["items"]] == ["tpl-table", "tpl-chair"]

    detail = client.get(f"/api/reservations/{booking['id']}", headers=tourist_headers)
    assert detail.status_code == 200 and detail.json()["layout"] == booking["layout"]

    wrong_size = room_layout(room)
    wrong_size["width"] = room["width"] - 1
    bad = client.post(
        "/api/reservations",
        headers=tourist_headers,
        json=room_booking(room["id"], future_day(43), layout=wrong_size, party=2),
    )
    assert bad.status_code == 422 and bad.json()["code"] == "layout_dimension_mismatch"

    missing = client.post(
        "/api/reservations",
        headers=tourist_headers,
        json=room_booking(room["id"], future_day(43), party=2),
    )
    assert missing.status_code == 422 and missing.json()["code"] == "layout_required"


def test_template_requires_review_then_toggles_visibility(client, tourist_headers, merchant_headers, admin_headers):
    room = _room(client, tourist_headers, "星轨包厢")
    before = client.get(f"/api/rooms/{room['id']}/templates", headers=tourist_headers).json()
    assert all(t["status"] == "published" for t in before)

    too_big = template_payload(room, "Pytest 超额模板", capacity=room["capacity"] + 1)
    assert client.post("/api/merchant/templates", headers=merchant_headers, json=too_big).status_code == 422

    created = client.post(
        "/api/merchant/templates",
        headers=merchant_headers,
        json=template_payload(room, "Pytest 审核圆桌", capacity=4, description="初始说明"),
    )
    assert created.status_code == 200, created.text
    draft = created.json()
    tid = draft["id"]
    assert draft["status"] == "draft" and draft["room_id"] == room["id"]
    assert all(item["origin"] == "template" for item in draft["layout"]["items"])
    # 草稿对游客不可见
    after_draft = client.get(f"/api/rooms/{room['id']}/templates", headers=tourist_headers).json()
    assert tid not in [t["id"] for t in after_draft]

    # 空布局可以存草稿，但提交审核必须至少有桌子和椅子
    empty = template_payload(room, "Pytest 空模板")
    empty["layout"]["items"] = []
    empty_created = client.post("/api/merchant/templates", headers=merchant_headers, json=empty)
    assert empty_created.status_code == 200 and empty_created.json()["status"] == "draft"
    assert client.post(f"/api/merchant/templates/{empty_created.json()['id']}/submit", headers=merchant_headers).json()["code"] == "template_needs_furniture"

    submitted = client.post(f"/api/merchant/templates/{tid}/submit", headers=merchant_headers)
    assert submitted.status_code == 200 and submitted.json()["status"] == "pending_review"

    # 待审核不可编辑、不可跳过管理员
    blocked_edit = client.put(f"/api/merchant/templates/{tid}", headers=merchant_headers, json={"description": "越权修改"})
    assert blocked_edit.status_code == 409 and blocked_edit.json()["code"] == "template_not_editable"
    assert client.post(f"/api/admin/templates/{tid}/review", headers=merchant_headers, json={"status": "published", "note": "自审"}).status_code == 403

    rejected = client.post(f"/api/admin/templates/{tid}/review", headers=admin_headers, json={"status": "rejected", "note": "请补充说明并使用更清楚的桌型"})
    assert rejected.status_code == 200 and rejected.json()["status"] == "rejected"
    assert rejected.json()["review_note"] == "请补充说明并使用更清楚的桌型"
    assert tid not in [t["id"] for t in client.get(f"/api/rooms/{room['id']}/templates", headers=tourist_headers).json()]

    # 被驳回后商家可以修改并重新提交
    revised = client.put(f"/api/merchant/templates/{tid}", headers=merchant_headers, json={"description": "已补充：适合六人推理局"})
    assert revised.status_code == 200 and revised.json()["description"] == "已补充：适合六人推理局"
    again = client.post(f"/api/merchant/templates/{tid}/submit", headers=merchant_headers)
    assert again.status_code == 200 and again.json()["status"] == "pending_review"

    published = client.post(f"/api/admin/templates/{tid}/review", headers=admin_headers, json={"status": "published", "note": "审核通过，可上架"})
    assert published.status_code == 200 and published.json()["status"] == "published"
    assert published.json()["review_note"] == "审核通过，可上架"
    visible = client.get(f"/api/rooms/{room['id']}/templates", headers=tourist_headers).json()
    assert tid in [t["id"] for t in visible]
    public = client.get("/api/public/overview").json()
    assert tid in [t["id"] for t in public["templates"]]

    # 审核完毕不可重复审核，上架后不可直接改
    assert client.post(f"/api/admin/templates/{tid}/review", headers=admin_headers, json={"status": "rejected", "note": "改主意"}).json()["code"] == "template_not_pending_review"
    assert client.put(f"/api/merchant/templates/{tid}", headers=merchant_headers, json={"name": "改名"}).json()["code"] == "template_not_editable"
    audit = client.get("/api/admin/audit-logs", headers=admin_headers, params={"action": "template.published"}).json()
    assert any(row["target_id"] == tid for row in audit)
