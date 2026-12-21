"""桌椅布局的纯几何计算，前后端使用同一套简化 AABB 规则。"""
from __future__ import annotations

import math
from typing import Any

TABLE_TYPES = ("table_round", "table_square", "table_long")
ITEM_TYPES = TABLE_TYPES + ("chair",)
SEVERE_OVERLAP_RATIO = 0.5
EPSILON = 0.01


def is_table(item: dict[str, Any]) -> bool:
    return item.get("type") in TABLE_TYPES


def count_items(layout: dict[str, Any]) -> tuple[int, int]:
    items = layout.get("items", [])
    tables = sum(1 for item in items if is_table(item))
    chairs = sum(1 for item in items if item.get("type") == "chair")
    return tables, chairs


def rotated_aabb(item: dict[str, Any]) -> tuple[float, float, float, float]:
    """返回旋转矩形轴对齐包围盒 (min_x, min_y, max_x, max_y)。x/y 为元素中心。"""
    angle = math.radians(float(item.get("rotation", 0) or 0))
    c, s = abs(math.cos(angle)), abs(math.sin(angle))
    w, h = float(item["width"]), float(item["height"])
    half_w = (w * c + h * s) / 2
    half_h = (w * s + h * c) / 2
    x, y = float(item["x"]), float(item["y"])
    return x - half_w, y - half_h, x + half_w, y + half_h


def intersection_area(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> float:
    x1 = max(a[0], b[0])
    y1 = max(a[1], b[1])
    x2 = min(a[2], b[2])
    y2 = min(a[3], b[3])
    if x2 <= x1 or y2 <= y1:
        return 0.0
    return (x2 - x1) * (y2 - y1)


def overlap_ratio(a: dict[str, Any], b: dict[str, Any]) -> float:
    area_a = float(a["width"]) * float(a["height"])
    area_b = float(b["width"]) * float(b["height"])
    min_area = min(area_a, area_b)
    if min_area <= 0:
        return 0.0
    return intersection_area(rotated_aabb(a), rotated_aabb(b)) / min_area


def analyze_layout(layout: dict[str, Any], width: float, height: float, *, severe_ratio: float = SEVERE_OVERLAP_RATIO) -> dict[str, Any]:
    """检查边界与两两重叠。轻微重叠只作为警告；超过阈值的严重重叠会列入 severe。"""
    items = layout.get("items", [])
    out_of_bounds: list[dict[str, Any]] = []
    for item in items:
        min_x, min_y, max_x, max_y = rotated_aabb(item)
        if min_x < -EPSILON or min_y < -EPSILON or max_x > width + EPSILON or max_y > height + EPSILON:
            out_of_bounds.append(
                {
                    "id": item["id"],
                    "type": item["type"],
                    "min_x": round(min_x, 2),
                    "min_y": round(min_y, 2),
                    "max_x": round(max_x, 2),
                    "max_y": round(max_y, 2),
                }
            )

    overlaps: list[dict[str, Any]] = []
    for index, first in enumerate(items):
        for second in items[index + 1 :]:
            ratio = overlap_ratio(first, second)
            if ratio > 0.02:
                overlaps.append(
                    {
                        "a": first["id"],
                        "b": second["id"],
                        "ratio": round(ratio, 3),
                        "severe": ratio >= severe_ratio,
                    }
                )
    severe = [pair for pair in overlaps if pair["severe"]]
    return {
        "out_of_bounds": out_of_bounds,
        "overlaps": overlaps,
        "severe_overlaps": severe,
        "severity_threshold": severe_ratio,
    }


def normalize_rotation(value: float) -> float:
    """将角度归一到 [0, 360)，保留两位小数。"""
    return round(float(value) % 360, 2)

