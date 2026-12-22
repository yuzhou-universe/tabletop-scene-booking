"""应用配置。所有时间均为场地所在的北京时间（UTC+8，存储为无时区本地时间）。"""
from __future__ import annotations

import os
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = PROJECT_ROOT / "data"
FRONTEND_DIR = PROJECT_ROOT / "frontend" / "dist"

# 可用环境变量 GAME_BOOKING_DATABASE 指向独立测试数据库。
DEFAULT_DB_PATH = DATA_DIR / "game_booking.db"
DATABASE_URL = os.getenv("GAME_BOOKING_DATABASE", f"sqlite:///{DEFAULT_DB_PATH.as_posix()}")
SECRET_KEY = os.getenv("GAME_BOOKING_SECRET", "dev-only-change-this-secret-before-deploying")
JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("GAME_BOOKING_TOKEN_MINUTES", "720"))
LOCAL_TZ = "Asia/Shanghai"

APP_NAME = "回合桌游 · 场景预约"
APP_VERSION = "1.0.0"

