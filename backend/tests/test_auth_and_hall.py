"""认证、权限与大厅预约/库存规则的核心后端测试。"""
from __future__ import annotations

from copy import deepcopy

from backend.tests.helpers import (
    at,
    future_day,
    hall_booking,
    hall_layout,
    hall_snapshot,
    set_hall_stock,
    with_extra_round_table,
)


def test_public_overview_and_role_guards(client, tourist_headers, merchant_headers, admin_headers):
    overview = client.get("/api/public/overview")
    assert overview.status_code == 200
    data = overview.json()
    assert data["hall_width"] == 960 and data["hall_height"] == 620
    assert len(data["rooms"]) == 3
    assert len(data["templates"]) >= 2
    assert all(t["status"] == "published" for t in data["templates"])
    assert len(data["base_layout"]["items"]) == 19

    assert client.get("/api/hall/layout").status_code == 401
    assert client.get("/api/me").status_code == 401
    assert client.get("/api/merchant/reservations", headers=tourist_headers).status_code == 403
    assert client.get("/api/admin/users", headers=tourist_headers).status_code == 403
    assert client.get("/api/admin/stats", headers=merchant_headers).status_code == 403
    assert client.get("/api/merchant/reservations", headers=merchant_headers).status_code == 200
    assert client.get("/api/admin/stats", headers=admin_headers).status_code == 200


def test_three_demo_accounts_login_and_me(client):
    for username, password, role in [
        ("tourist", "tourist123", "tourist"),
        ("merchant", "merchant123", "merchant"),
        ("admin", "admin123", "admin"),
    ]:
        response = client.post("/api/auth/login", json={"username": username, "password": password})
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["token_type"] == "bearer" and body["access_token"]
        assert body["user"]["role"] == role and body["user"]["username"] == username
        assert "password_hash" not in body["user"]
        me = client.get("/api/me", headers={"Authorization": "Bearer " + body["access_token"]})
        assert me.status_code == 200 and me.json()["role"] == role

    assert client.post("/api/auth/login", json={"username": "tourist", "password": "wrong-pass"}).status_code == 401
    assert client.get("/api/me", headers={"Authorization": "Bearer not-a-real-token"}).status_code == 401


def test_registration_only_creates_tourist_and_rejects_duplicate(client):
    response = client.post("/api/auth/register", json={"username": "new_player", "password": "newpass123"})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["user"]["role"] == "tourist"
    assert "password" not in body["user"]
    headers = {"Authorization": "Bearer " + body["access_token"]}
    assert client.get("/api/me", headers=headers).json()["username"] == "new_player"

    duplicate = client.post("/api/auth/register", json={"username": "new_player", "password": "another123"})
    assert duplicate.status_code == 409
    forged = client.post(
        "/api/auth/register",
        json={"username": "forged_admin", "password": "newpass123", "role": "admin"},
    )
    assert forged.status_code == 422
    assert client.get("/api/me", headers=headers).json()["role"] == "tourist"


def test_merchant_can_edit_hall_base_layout_and_stock(client, tourist_headers, merchant_headers):
    before = hall_snapshot(client, tourist_headers)
    assert before["hall_table_stock"] == 6 and before["hall_chair_stock"] == 24
    layout = before["layout"]
    assert len(layout["items"]) == 19
    assert all(item["origin"] == "base" for item in layout["items"])

    long_table = next(item for item in layout["items"] if item["id"] == "base-long")
    long_table["x"] = 300  # 平移 10px，不压到周围椅子
    # 方桌旋转 15° 后与四把椅子仍有间隙，可安全验证 base 元素可旋转
    next(item for item in layout["items"] if item["id"] == "base-square")["rotation"] = 15
    layout["items"].append(
        {
            "id": "merchant-added-round",
            "type": "table_round",
            "x": 800,
            "y": 500,
            "width": 88,
            "height": 88,
            "rotation": 0,
            "seats": 4,
        }
    )
    response = client.put(
        "/api/merchant/hall/layout",
        headers=merchant_headers,
        json={"layout": layout, "hall_table_stock": 8, "hall_chair_stock": 30},
    )
    assert response.status_code == 200, response.text
    assert client.put(
        "/api/merchant/hall/layout",
        headers=tourist_headers,
        json={"layout": layout, "hall_table_stock": 8, "hall_chair_stock": 30},
    ).status_code == 403

    after = hall_snapshot(client, tourist_headers)
    assert after["hall_table_stock"] == 8 and after["hall_chair_stock"] == 30
    assert len(after["layout"]["items"]) == 20
    saved_long = next(item for item in after["layout"]["items"] if item["id"] == "base-long")
    assert saved_long["x"] == 300
    assert next(item for item in after["layout"]["items"] if item["id"] == "base-square")["rotation"] == 15
    added = next(item for item in after["layout"]["items"] if item["id"] == "merchant-added-round")
    assert added["origin"] == "base"  # 商家保存后，新增元素也成为新的基准元素

    too_small = client.put(
        "/api/merchant/hall/layout",
        headers=merchant_headers,
        json={"layout": after["layout"], "hall_table_stock": 2, "hall_chair_stock": 30},
    )
    assert too_small.status_code == 422 and too_small.json()["code"] == "stock_below_layout"
    assert hall_snapshot(client, tourist_headers)["hall_table_stock"] == 8  # 失败的保存不落库


def test_hall_booking_copies_layout_and_validates_geometry(client, tourist_headers):
    base = hall_layout(client, tourist_headers)
    first = client.post(
        "/api/reservations",
        headers=tourist_headers,
        json=hall_booking(base, future_day(30), note="沿窗那桌留给寿星"),
    )
    assert first.status_code == 200, first.text
    created = first.json()
    assert created["status"] == "pending_merchant"
    assert created["area_type"] == "hall" and created["layout_status"] == "pending"
    assert created["table_count"] == 3 and created["chair_count"] == 16
    assert created["id"] in [row["id"] for row in client.get("/api/reservations/my", headers=tourist_headers).json()]

    day = future_day(31)
    modified = with_extra_round_table(base)
    long_table = next(item for item in modified["items"] if item["id"] == "base-long")
    long_table["x"] = 300
    long_table["origin"] = "added"  # 试图伪装成游客添加的元素，服务端必须重算来源
    next(item for item in modified["items"] if item["id"] == "base-square")["rotation"] = 15
    ok = client.post("/api/reservations", headers=tourist_headers, json=hall_booking(modified, day))
    assert ok.status_code == 200, ok.text
    saved = ok.json()
    assert saved["table_count"] == 4 and saved["chair_count"] == 16
    assert saved["layout"]["width"] == 960 and saved["layout"]["height"] == 620
    assert next(i for i in saved["layout"]["items"] if i["id"] == "base-long")["origin"] == "base"
    assert next(i for i in saved["layout"]["items"] if i["id"] == "test-added-round")["origin"] == "added"

    deleted = deepcopy(base)
    deleted["items"] = [item for item in deleted["items"] if item["id"] != "base-long"]
    response = client.post("/api/reservations", headers=tourist_headers, json=hall_booking(deleted, day))
    assert response.status_code == 422 and response.json()["code"] == "hall_base_item_missing"
    assert "不可删除或替换" in response.json()["detail"]

    out_of_bounds = deepcopy(base)
    out_of_bounds["items"].append(
        {
            "id": "too-close-to-edge",
            "type": "table_round",
            "x": 930,
            "y": 30,
            "width": 88,
            "height": 88,
            "rotation": 0,
            "seats": 4,
        }
    )
    response = client.post("/api/reservations", headers=tourist_headers, json=hall_booking(out_of_bounds, day))
    assert response.status_code == 422 and response.json()["code"] == "layout_out_of_bounds"

    severe = deepcopy(base)
    severe["items"].append(
        {
            "id": "stacked-on-base-round",
            "type": "table_round",
            "x": 680,
            "y": 180,
            "width": 108,
            "height": 108,
            "rotation": 0,
            "seats": 4,
        }
    )
    response = client.post("/api/reservations", headers=tourist_headers, json=hall_booking(severe, day))
    assert response.status_code == 422 and response.json()["code"] == "severe_overlap"
    assert "严重重叠" in response.json()["detail"]


def test_hall_stock_is_shared_by_all_overlapping_requests(client, tourist_headers, merchant_headers):
    set_hall_stock(client, merchant_headers, tables=5, chairs=30)
    base = hall_layout(client, tourist_headers)
    day = future_day(34)

    first = client.post("/api/reservations", headers=tourist_headers, json=hall_booking(base, day, "10:00", "12:00"))
    assert first.status_code == 200, first.text
    second = client.post("/api/reservations", headers=tourist_headers, json=hall_booking(base, day, "11:00", "13:00"))
    assert second.status_code == 422, second.text
    assert second.json()["code"] == "hall_table_stock_exceeded"
    assert "大厅桌子数量超过库存" in second.json()["detail"]
    assert "同时间其他预约已占用 3 张" in second.json()["detail"]

    adjacent = client.post("/api/reservations", headers=tourist_headers, json=hall_booking(base, day, "12:00", "14:00"))
    assert adjacent.status_code == 200, adjacent.text  # 12:00 开始不占用 10:00–12:00 的库存
    mine = [row for row in client.get("/api/reservations/my", headers=tourist_headers).json() if row["start_time"].startswith(day)]
    assert {first.json()["id"], adjacent.json()["id"]} == {row["id"] for row in mine}


def test_hall_chair_stock_is_shared_and_stock_below_layout_rejected(client, tourist_headers, merchant_headers):
    set_hall_stock(client, merchant_headers, tables=30, chairs=20)
    base = hall_layout(client, tourist_headers)
    day = future_day(35)
    first = client.post("/api/reservations", headers=tourist_headers, json=hall_booking(base, day))
    assert first.status_code == 200, first.text
    second = client.post("/api/reservations", headers=tourist_headers, json=hall_booking(base, day))
    assert second.status_code == 422
    assert second.json()["code"] == "hall_chair_stock_exceeded"
    assert "大厅椅子数量超过库存" in second.json()["detail"]

    snapshot = hall_snapshot(client, tourist_headers)
    below = client.put(
        "/api/merchant/hall/layout",
        headers=merchant_headers,
        json={"layout": snapshot["layout"], "hall_table_stock": 30, "hall_chair_stock": 15},
    )
    assert below.status_code == 422 and below.json()["code"] == "stock_below_layout"


def test_hall_draft_does_not_hold_stock_until_resubmitted(client, tourist_headers, merchant_headers):
    set_hall_stock(client, merchant_headers, tables=5, chairs=30)
    base = hall_layout(client, tourist_headers)
    day = future_day(36)
    first = client.post("/api/reservations", headers=tourist_headers, json=hall_booking(base, day, "10:00", "12:00"))
    assert first.status_code == 200, first.text

    draft_response = client.post(
        "/api/reservations", headers=tourist_headers, json=hall_booking(base, day, save_as_draft=True)
    )
    assert draft_response.status_code == 200, draft_response.text
    draft = draft_response.json()
    assert draft["status"] == "draft"
    assert draft["id"] not in {first.json()["id"]}
    order_after_draft = client.post(
        "/api/reservations", headers=tourist_headers, json=hall_booking(base, day, "12:00", "14:00")
    )
    assert order_after_draft.status_code == 200  # 草稿不算占用，相邻时段仍能通过

    resubmit = client.patch(
        f"/api/reservations/{draft['id']}", headers=tourist_headers, json={"save_as_draft": False}
    )
    assert resubmit.status_code == 422 and resubmit.json()["code"] == "hall_table_stock_exceeded"

    moved = client.patch(
        f"/api/reservations/{draft['id']}",
        headers=tourist_headers,
        json={
            "save_as_draft": False,
            "start_time": at(day, "14:00"),
            "end_time": at(day, "16:00"),
        },
    )
    assert moved.status_code == 200, moved.text
    assert moved.json()["status"] == "pending_merchant"
    assert moved.json()["start_time"] == at(day, "14:00")
    assert moved.json()["table_count"] == 3
