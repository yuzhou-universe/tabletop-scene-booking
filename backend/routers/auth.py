from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..auth import (
    create_access_token,
    get_current_user,
    hash_password,
    user_public,
    verify_password,
)
from ..database import get_db
from ..models import User
from ..schemas import LoginRequest, RegisterRequest
from ..services import BOOKING_LOCK, log_audit, now_local

router = APIRouter(prefix="/api/auth", tags=["认证"])
me_router = APIRouter(prefix="/api", tags=["认证"])


def _auth_payload(user: User) -> dict:
    return {
        "access_token": create_access_token(user),
        "token_type": "bearer",
        "user": user_public(user),
    }


@router.post("/register", summary="注册游客账号")
def register(payload: RegisterRequest, db: Session = Depends(get_db)) -> dict:
    with BOOKING_LOCK:
        existing = db.query(User).filter(User.username == payload.username).first()
        if existing is not None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="用户名已被使用，请换一个")
        user = User(
            username=payload.username,
            password_hash=hash_password(payload.password),
            role="tourist",
            created_at=now_local(),
        )
        db.add(user)
        db.flush()
        log_audit(db, user.id, "auth.register", "user", user.id, {"username": user.username, "role": "tourist"})
        db.commit()
        return _auth_payload(user)


@router.post("/login", summary="登录并获取 JWT")
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> dict:
    username = payload.username.strip()
    user = db.query(User).filter(User.username == username).first()
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="用户名或密码不正确",
            headers={"WWW-Authenticate": "Bearer"},
        )
    log_audit(db, user.id, "auth.login", "user", user.id, {"username": user.username, "role": user.role})
    db.commit()
    return _auth_payload(user)


@me_router.get("/me", summary="当前登录用户")
def me(user: User = Depends(get_current_user)) -> dict:
    return user_public(user)

