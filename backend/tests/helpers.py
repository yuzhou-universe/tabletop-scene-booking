"""测试用的少量组装函数（账号、布局、预约请求体）。"""
from __future__ import annotations

from copy import deepcopy
from datetime import timedelta
from typing import Any

from backend.services import now_local


def login_headers(client, username: str, password: str) -> dict[str, str]:
    response = client.post("/api/auth/login", json={"username": username, "password": password})
    assert response.status_code == 200, response.text
    return {"Authorization": "Bearer " + response.json()["access_token"]}


def future_day(days: int = 30) -> str:
    """测试日期远离相对今天生成的演示数据，避免误对话。"""
    return (now_local().date() + timedelta(days=days)).isoformat()


def at(day: str, time_text: str) -> str:
    return f"{day}T{time_text}:00"


def hall_snapshot(client, headers) -> dict[str, Any]:
    response = client.get("/api/hall/layout", headers=headers)
    assert response.status_code == 200, response.text
    return deepcopy(response.json())


def hall_layout(client, headers) -> dict[str, Any]:
    return hall_snapshot(client, headers)["layout"]


def set_hall_stock(client, merchant_headers, tables: int, chairs: int) -> dict[str, Any]:
    layout = hall_layout(client, merchant_headers)
    response = client.put(
        "/api/merchant/hall/layout",
        headers=merchant_headers,
        json={"layout": layout, "hall_table_stock": tables, "hall_chair_stock": chairs},
    )
    assert response.status_code == 200, response.text
    return response.json()


def with_extra_round_table(layout: dict[str, Any], item_id: str = "test-added-round") -> dict[str, Any]:
    extra = deepcopy(layout)
    extra["items"].append(
        {
            "id": item_id,
            "type": "table_round",
            "x": 800,
            "y": 500,
            "width": 88,
            "height": 88,
            "rotation": 0,
            "seats": 4,
            "origin": "added",
        }
    )
    return extra


def hall_booking(layout: dict[str, Any], day: str, start: str = "10:00", end: str = "12:00", *, party: int = 4, save_as_draft: bool = False, note: str = "") -> dict[str, Any]:
    return {
        "area_type": "hall",
        "start_time": at(day, start),
        "end_time": at(day, end),
        "party_size": party,
        "layout": layout,
        "note": note,
        "save_as_draft": save_as_draft,
    }


def room_booking(room_id: int, day: str, start: str = "10:00", end: str = "12:00", *, party: int = 4, template_id: int | None = None, layout: dict[str, Any] | None = None, save_as_draft: bool = False, note: str = "") -> dict[str, Any]:
    payload: dict[str, Any] = {
        "area_type": "room",
        "room_id": room_id,
        "start_time": at(day, start),
        "end_time": at(day, end),
        "party_size": party,
        "note": note,
        "save_as_draft": save_as_draft,
    }
    if template_id is not None:
        payload["template_id"] = template_id
    if layout is not None:
        payload["layout"] = layout
    return payload


def room_summary(client, headers, room_id: int) -> dict[str, Any]:
    response = client.get(f"/api/rooms/{room_id}", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def first_room_by_name(client, headers) -> dict[int, dict[str, Any]]:
    response = client.get("/api/rooms", headers=headers)
    assert response.status_code == 200, response.text
    return {room["id"]: room for room in response.json()}


def published_template(client, headers, room_id: int) -> dict[str, Any]:
    response = client.get(f"/api/rooms/{room_id}/templates", headers=headers)
    assert response.status_code == 200, response.text
    templates = response.json()
    assert templates, "该包厢应至少有一个已上架模板"
    return deepcopy(templates[0])


def room_layout(room: dict[str, Any]) -> dict[str, Any]:
    """一个合法的一桌一椅自定义/模板布局（尺寸从实际房间读取）。"""
    w = float(room["width"])
    h = float(room["height"])
    return {
        "width": w,
        "height": h,
        "items": [
            {"id": "tpl-table", "type": "table_round", "x": w / 2, "y": h / 2, "width": 100, "height": 100, "rotation": 0, "seats": 4},
            {"id": "tpl-chair", "type": "chair", "x": w / 2 - 120, "y": h / 2, "width": 36, "height": 36, "rotation": 0},
        ],
    }


def template_payload(room: dict[str, Any], name: str, *, capacity: int | None = None, description: str = "pytest 用模板") -> dict[str, Any]:
    return {
        "room_id": room["id"],
        "name": name,
        "description": description,
        "capacity": capacity if capacity is not None else min(4, room["capacity"]),
        "layout": room_layout(room),
    }
