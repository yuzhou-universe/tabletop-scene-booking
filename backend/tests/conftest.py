"""pytest 共享配置：在导入应用前切换到独立临时 SQLite，绝不碰 data/game_booking.db。"""
from __future__ import annotations

import atexit
import os
import shutil
import tempfile
from pathlib import Path

import pytest

# Windows 的 host 临时目录对子进程 SQLite 不一定可写，因此把一次性测试库放在测试包内，
# 进程退出时自动清理；每次运行都会重新创建并用 drop_all + seed 重置。
_TEST_DIR = Path(tempfile.mkdtemp(prefix="_pytest_tmp_", dir=Path(__file__).resolve().parent))
atexit.register(shutil.rmtree, str(_TEST_DIR), ignore_errors=True)
os.environ["GAME_BOOKING_DATABASE"] = "sqlite:///" + (_TEST_DIR / "tests.db").as_posix()
os.environ["GAME_BOOKING_SECRET"] = "pytest-only-secret-never-for-deployment"

from fastapi.testclient import TestClient  # noqa: E402

from backend.database import Base, engine  # noqa: E402
from backend.main import app  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def _remove_test_database():
    """Close pooled SQLite handles before removing the per-run test directory."""
    yield
    from backend.database import engine

    engine.dispose()
    shutil.rmtree(_TEST_DIR, ignore_errors=True)


@pytest.fixture()
def client():
    """每个用例都从干净数据库开始；TestClient 的 lifespan 会建表并执行一次 seed。"""
    Base.metadata.drop_all(bind=engine)
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture()
def tourist_headers(client):
    from backend.tests.helpers import login_headers

    return login_headers(client, "tourist", "tourist123")


@pytest.fixture()
def merchant_headers(client):
    from backend.tests.helpers import login_headers

    return login_headers(client, "merchant", "merchant123")


@pytest.fixture()
def admin_headers(client):
    from backend.tests.helpers import login_headers

    return login_headers(client, "admin", "admin123")
