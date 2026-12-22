"""FastAPI 入口：建表、种子数据、API 路由、前端静态托管。"""
from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import APP_NAME, APP_VERSION, FRONTEND_DIR
from .database import Base, SessionLocal, engine
from .routers import admin, auth, merchant, reservations, venue
from .seed import seed_database
from .services import ServiceError


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title=APP_NAME,
    version=APP_VERSION,
    description="桌面游戏场景预约系统：大厅摆放偏好 + 包厢模板预约 + 商家/管理员工作台",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5500", "http://127.0.0.1:5500", "http://localhost:8000", "http://127.0.0.1:8000"],
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(ServiceError)
async def service_error_handler(_: Request, exc: ServiceError) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.message, "code": exc.code})


@app.exception_handler(RequestValidationError)
async def validation_error_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
    errors = exc.errors()
    first = errors[0] if errors else {}
    location = ".".join(str(part) for part in first.get("loc", []) if part not in {"body", "query", "path"})
    message = str(first.get("msg", "请求参数不合法")).replace("Value error, ", "")
    detail = f"请求参数不合法{f'（{location}）' if location else ''}：{message}"
    return JSONResponse(status_code=422, content={"detail": detail, "code": "request_validation_error"})


@app.get("/api/health", tags=["系统"], summary="健康检查")
def health() -> dict:
    return {"status": "ok", "app": APP_NAME, "version": APP_VERSION}


app.include_router(auth.router)
app.include_router(auth.me_router)
app.include_router(venue.router)
app.include_router(reservations.router)
app.include_router(merchant.router)
app.include_router(admin.router)

if FRONTEND_DIR.is_dir():
    app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")


@app.get("/", include_in_schema=False)
def index():
    index_file = FRONTEND_DIR / "index.html"
    if not index_file.is_file():
        return JSONResponse(status_code=503, content={"detail": "前端尚未构建：缺少 frontend/dist/index.html，请在 frontend 目录运行 npm run build"})
    return FileResponse(index_file)


@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    icon = FRONTEND_DIR / "assets" / "favicon.svg"
    if icon.is_file():
        return FileResponse(icon, media_type="image/svg+xml")
    return JSONResponse(status_code=204, content=None)

