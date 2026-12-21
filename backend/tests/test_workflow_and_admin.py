"""预约状态机、摆放单导出/打印、管理员异常处理与权限边界测试。"""
from __future__ import annotations

from collections import Counter

from backend.tests.helpers import (
    at,
    future_day,
    hall_booking,
    hall_layout,
    with_extra_round_table,
)


def _pair_count(response):
    return response.json().get("code"), response.text[:300]


def test_merchant_review_confirmation_order_export_print_and_completion(
    client, tourist_headers, merchant_headers
):
    base = hall_layout(client, tourist_headers)
    day = future_day(44)
    created = client.post(
        "/api/reservations",
        headers=tourist_headers,
        json=hall_booking(base, day, "10:00", "12:00", party=4, note="想坐在靠窗的位置"),
    )
    assert created.status_code == 200, created.text
    rid = created.json()["id"]
    assert created.json()["status"] == "pending_merchant"

    # 游客不能调用商家审核接口；商家不能跳过非法状态
    assert client.patch(
        f"/api/merchant/reservations/{rid}/status",
        headers=tourist_headers,
        json={"status": "confirmed", "note": ""},
    ).status_code == 403
    invalid = client.patch(
        f"/api/merchant/reservations/{rid}/status",
        headers=merchant_headers,
        json={"status": "completed", "note": "未确认就想完成"},
    )
    assert invalid.status_code == 409 and invalid.json()["code"] == "invalid_status_transition"

    # 要求调整必须写说明
    no_note = client.patch(
        f"/api/merchant/reservations/{rid}/status",
        headers=merchant_headers,
        json={"status": "needs_adjust", "note": ""},
    )
    assert no_note.status_code == 422 and no_note.json()["code"] == "adjust_note_required"

    adjust = client.patch(
        f"/api/merchant/reservations/{rid}/status",
        headers=merchant_headers,
        json={"status": "needs_adjust", "note": "请把新增圆桌挪到右下角，并补一把椅子"},
    )
    assert adjust.status_code == 200, adjust.text
    assert adjust.json()["status"] == "needs_adjust"
    assert adjust.json()["layout_status"] == "needs_adjust"
    assert "右下角" in adjust.json()["merchant_note"]

    # 需调整后不能直接确认，必须由游客改稿并重新提交
    skip = client.patch(
        f"/api/merchant/reservations/{rid}/status",
        headers=merchant_headers,
        json={"status": "confirmed", "note": "跳过游客修改"},
    )
    assert skip.status_code == 409 and skip.json()["code"] == "invalid_status_transition"
    assert client.get(f"/api/reservations/{rid}/layout-order", headers=tourist_headers).status_code == 404

    adjusted = with_extra_round_table(base)
    updated = client.patch(
        f"/api/reservations/{rid}",
        headers=tourist_headers,
        json={
            "start_time": at(day, "10:00"),
            "end_time": at(day, "12:00"),
            "party_size": 4,
            "layout": adjusted,
            "note": "已按商家意见调整：新增圆桌放到右下角，补一把椅子。",
            "save_as_draft": False,
        },
    )
    assert updated.status_code == 200, updated.text
    resubmitted = updated.json()
    assert resubmitted["status"] == "pending_merchant" and resubmitted["layout_status"] == "pending"
    assert resubmitted["merchant_note"] is None
    assert resubmitted["table_count"] == 4 and resubmitted["chair_count"] == 16
    assert resubmitted["layout"]["items"] == adjusted["items"]

    confirmed = client.patch(
        f"/api/merchant/reservations/{rid}/status",
        headers=merchant_headers,
        json={"status": "confirmed", "note": "已确认，工作人员请按图摆放"},
    )
    assert confirmed.status_code == 200, confirmed.text
    confirmed_body = confirmed.json()
    order_id = confirmed_body["layout_order_id"]
    assert order_id and confirmed_body["status"] == "confirmed"
    assert confirmed_body["layout_status"] == "accepted"
    assert confirmed_body["order_status"] == "ready"

    order = client.get(f"/api/reservations/{rid}/layout-order", headers=tourist_headers)
    assert order.status_code == 200, order.text
    order_body = order.json()
    assert order_body["id"] == order_id and order_body["reservation_id"] == rid
    assert order_body["status"] == "ready" and order_body["printed_at"] is None
    assert order_body["table_count"] == 4 and order_body["chair_count"] == 16
    assert order_body["layout"]["items"] == adjusted["items"]
    assert order_body["reservation"]["id"] == rid
    assert order_body["reservation"]["area_type"] == "hall"

    merchant_orders = client.get("/api/merchant/layout-orders", headers=merchant_headers).json()
    assert order_id in [row["id"] for row in merchant_orders]

    export = client.get(f"/api/merchant/layout-orders/{order_id}/export", headers=merchant_headers)
    assert export.status_code == 200, export.text
    assert "attachment" in export.headers["content-disposition"]
    assert f"layout-order-{order_id}.json" in export.headers["content-disposition"]
    exported = export.json()
    assert exported["id"] == order_id and exported["reservation_id"] == rid
    assert exported["table_count"] == 4 and exported["chair_count"] == 16
    assert exported["layout"]["items"] == adjusted["items"]
    assert exported["reservation"]["start_time"].startswith(day)
    assert exported["note"] == "已按商家意见调整：新增圆桌放到右下角，补一把椅子。"
    assert client.get(f"/api/merchant/layout-orders/{order_id}/export", headers=tourist_headers).status_code == 403

    printed = client.post(f"/api/merchant/layout-orders/{order_id}/printed", headers=merchant_headers)
    assert printed.status_code == 200, printed.text
    assert printed.json()["status"] == "printed" and printed.json()["printed_at"] is not None
    audit = client.get(
        "/api/merchant/audit-logs",
        headers=merchant_headers,
        params={"action": "order.printed"},
    ).json()
    assert any(row["target_id"] == order_id for row in audit)

    # 确认后游客不可取消，商家只能标记完成
    cancelled_after_confirm = client.post(f"/api/reservations/{rid}/cancel", headers=tourist_headers)
    assert cancelled_after_confirm.status_code == 409
    done = client.patch(
        f"/api/merchant/reservations/{rid}/status",
        headers=merchant_headers,
        json={"status": "completed", "note": "活动结束，桌面清点完毕"},
    )
    assert done.status_code == 200 and done.json()["status"] == "completed"
    again = client.patch(
        f"/api/merchant/reservations/{rid}/status",
        headers=merchant_headers,
        json={"status": "rejected", "note": "已经完成后不能再拒绝"},
    )
    assert again.status_code == 409 and again.json()["code"] == "invalid_status_transition"

    # 另一单直接拒绝：拒绝不会生成摆放单
    rejected_create = client.post(
        "/api/reservations",
        headers=tourist_headers,
        json=hall_booking(base, future_day(45), "14:00", "16:00", party=5, note="可能超时"),
    )
    assert rejected_create.status_code == 200, rejected_create.text
    rid2 = rejected_create.json()["id"]
    rejected = client.patch(
        f"/api/merchant/reservations/{rid2}/status",
        headers=merchant_headers,
        json={"status": "rejected", "note": "当天有店内赛事，无法接待"},
    )
    assert rejected.status_code == 200 and rejected.json()["status"] == "rejected"
    assert client.get(f"/api/reservations/{rid2}/layout-order", headers=tourist_headers).status_code == 404
    cannot_confirm = client.patch(
        f"/api/merchant/reservations/{rid2}/status",
        headers=merchant_headers,
        json={"status": "confirmed", "note": "想翻盘"},
    )
    assert cannot_confirm.status_code == 409 and cannot_confirm.json()["code"] == "invalid_status_transition"


def test_owner_scope_cancel_and_admin_handling_stats_audit(client, tourist_headers, merchant_headers, admin_headers):
    base = hall_layout(client, tourist_headers)
    day = future_day(46)
    mine = client.post("/api/reservations", headers=tourist_headers, json=hall_booking(base, day))
    assert mine.status_code == 200, mine.text
    rid = mine.json()["id"]

    registration = client.post("/api/auth/register", json={"username": "other_player", "password": "otherpass123"})
    assert registration.status_code == 200, registration.text
    other_headers = {"Authorization": "Bearer " + registration.json()["access_token"]}

    # 别的游客看不到、改不了、取消不了、也拿不到别人的摆放单
    assert client.get(f"/api/reservations/{rid}", headers=other_headers).status_code == 403
    assert client.get(f"/api/reservations/{rid}/layout-order", headers=other_headers).status_code == 403
    assert client.post(f"/api/reservations/{rid}/cancel", headers=other_headers).status_code == 403
    assert client.patch(f"/api/reservations/{rid}", headers=other_headers, json={"note": "越权"}).status_code == 403
    assert rid not in [r["id"] for r in client.get("/api/reservations/my", headers=other_headers).json()]

    # 本人的待确认预约可以取消，但取消后不可再次取消或编辑重提交
    cancelled = client.post(f"/api/reservations/{rid}/cancel", headers=tourist_headers)
    assert cancelled.status_code == 200 and cancelled.json()["status"] == "cancelled"
    assert client.post(f"/api/reservations/{rid}/cancel", headers=tourist_headers).status_code == 409
    assert client.patch(f"/api/reservations/{rid}", headers=tourist_headers, json={"note": "取消后重提交"}).status_code == 409

    other_booking = client.post(
        "/api/reservations", headers=other_headers, json=hall_booking(base, future_day(47), "14:00", "16:00")
    )
    assert other_booking.status_code == 200, other_booking.text
    assert other_booking.json()["id"] in [r["id"] for r in client.get("/api/reservations/my", headers=other_headers).json()]
    assert other_booking.json()["id"] not in [r["id"] for r in client.get("/api/reservations/my", headers=tourist_headers).json()]

    all_admin = client.get("/api/admin/reservations", headers=admin_headers).json()
    assert len(all_admin) == 11  # 9 条演示预约 + 本次新建 2 条
    only_rooms = client.get("/api/admin/reservations", headers=admin_headers, params={"area_type": "room"}).json()
    assert only_rooms and all(r["area_type"] == "room" for r in only_rooms)
    filtered = client.get(
        "/api/admin/reservations", headers=admin_headers, params={"status": "pending_merchant", "area_type": "hall"}
    ).json()
    assert all(r["status"] == "pending_merchant" and r["area_type"] == "hall" for r in filtered)

    # 管理员不能直接把待确认预约标为已完成，但可以异常驳回并留下管理员备注
    pending = next(r for r in all_admin if r["status"] == "pending_merchant")
    bad_complete = client.patch(
        f"/api/admin/reservations/{pending['id']}/status", headers=admin_headers, json={"status": "completed", "note": ""}
    )
    assert bad_complete.status_code == 409 and bad_complete.json()["code"] == "invalid_status_transition"
    rejected = client.patch(
        f"/api/admin/reservations/{pending['id']}/status",
        headers=admin_headers,
        json={"status": "rejected", "note": "pytest 管理员异常驳回"},
    )
    assert rejected.status_code == 200 and rejected.json()["status"] == "rejected"
    assert rejected.json()["merchant_note"] == "[管理员] pytest 管理员异常驳回"

    # 管理员取消一个已确认的包厢预约：其摆放单必须作废，且不能再登记打印
    confirmed_room = next(r for r in all_admin if r["status"] == "confirmed" and r["area_type"] == "room")
    assert confirmed_room["layout_order_id"]
    cancelled_room = client.patch(
        f"/api/admin/reservations/{confirmed_room['id']}/status",
        headers=admin_headers,
        json={"status": "cancelled", "note": "pytest 管理员异常取消"},
    )
    assert cancelled_room.status_code == 200 and cancelled_room.json()["status"] == "cancelled"
    orders = client.get("/api/merchant/layout-orders", headers=merchant_headers).json()
    void_order = next(o for o in orders if o["reservation_id"] == confirmed_room["id"])
    assert void_order["status"] == "void"
    print_void = client.post(f"/api/merchant/layout-orders/{void_order['id']}/printed", headers=merchant_headers)
    assert print_void.status_code == 409 and print_void.json()["code"] == "order_void"
    assert client.patch(
        f"/api/admin/reservations/{pending['id']}/status", headers=admin_headers, json={"status": "cancelled", "note": ""}
    ).status_code == 409

    # 审计日志：能按 action 过滤，且记录目标 id；游客无法读管理员接口
    admin_cancel_logs = client.get(
        "/api/admin/audit-logs", headers=admin_headers, params={"action": "admin.reservation_cancelled"}
    ).json()
    assert any(log["target_id"] == confirmed_room["id"] for log in admin_cancel_logs)
    assert all(log["action"] == "admin.reservation_cancelled" for log in admin_cancel_logs)
    assert client.get("/api/admin/audit-logs", headers=tourist_headers).status_code == 403

    # 用户列表不泄露密码哈希，且能看到新注册的游客
    users = client.get("/api/admin/users", headers=admin_headers).json()
    assert {"tourist", "merchant", "admin", "other_player"} <= {u["username"] for u in users}
    assert all("password_hash" not in u for u in users)
    assert next(u for u in users if u["username"] == "other_player")["reservation_count"] == 1

    final_admin = client.get("/api/admin/reservations", headers=admin_headers).json()
    stats = client.get("/api/admin/stats", headers=admin_headers).json()
    assert stats["users"]["total"] == len(users)
    assert stats["reservations"]["total"] == len(final_admin) == 11
    status_counts = Counter(r["status"] for r in final_admin)
    area_counts = Counter(r["area_type"] for r in final_admin)
    statuses = ("draft", "pending_merchant", "confirmed", "needs_adjust", "rejected", "cancelled", "completed")
    assert stats["reservations"]["by_status"] == {status: status_counts.get(status, 0) for status in statuses}
    assert stats["reservations"]["by_area"] == {"hall": area_counts.get("hall", 0), "room": area_counts.get("room", 0)}
    assert sum(stats["templates"]["by_status"].values()) == stats["templates"]["total"]
    assert stats["rooms"]["total"] == 3 and stats["rooms"]["active"] == 3
    expected_popularity = Counter(
        r["room_id"] for r in final_admin if r["area_type"] == "room" and r["status"] in {"confirmed", "completed"}
    )
    assert {row["room_id"]: row["count"] for row in stats["room_popularity"]} == {
        room_id: expected_popularity.get(room_id, 0) for room_id in range(1, 4)
    }

    # 管理员模板队列按状态筛选，权限边界（商家不能看用户列表/统计）
    pending_templates = client.get("/api/admin/templates", headers=admin_headers, params={"status": "pending_review"}).json()
    assert pending_templates and all(t["status"] == "pending_review" for t in pending_templates)
    assert client.get("/api/admin/users", headers=merchant_headers).status_code == 403
    assert client.get("/api/admin/audit-logs", headers=merchant_headers).status_code == 403
