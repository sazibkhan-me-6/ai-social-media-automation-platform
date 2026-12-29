from __future__ import annotations

from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel, EmailStr
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, log_audit, require_roles
from app.core.database import get_db
from app.core.security import create_access_token, get_password_hash, verify_password
from app.models import User

router = APIRouter(prefix="/auth", tags=["Authentication & Users"])


class LoginRequest(BaseModel):
    email: str
    password: str


class UserCreate(BaseModel):
    email: str
    full_name: str
    password: str
    role: str = "agency_manager"
    client_id: Optional[int] = None
    timezone: str = "UTC"


class UserOut(BaseModel):
    id: int
    email: str
    full_name: str
    role: str
    client_id: Optional[int]
    is_active: bool
    timezone: str

    class Config:
        from_attributes = True


@router.post("/login")
def login(form_data: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == form_data.username.lower().strip()).first()
    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is deactivated.")
    token = create_access_token({"sub": str(user.id), "role": user.role})
    log_audit(db, user, "login", "user", user.id)
    db.commit()
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": UserOut.model_validate(user),
    }


@router.post("/login-json")
def login_json(payload: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email.lower().strip()).first()
    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is deactivated.")
    token = create_access_token({"sub": str(user.id), "role": user.role})
    log_audit(db, user, "login", "user", user.id)
    db.commit()
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": UserOut.model_validate(user),
    }


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user


@router.get("/users", response_model=List[UserOut])
def list_users(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("super_admin", "agency_manager")),
):
    return db.query(User).order_by(User.created_at.desc()).all()


@router.post("/users", response_model=UserOut, status_code=201)
def create_user(
    payload: UserCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("super_admin")),
):
    email = payload.email.lower().strip()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="A user with this email already exists.")
    if payload.role not in ("super_admin", "agency_manager", "client_user", "viewer"):
        raise HTTPException(status_code=400, detail="Invalid role.")
    user = User(
        email=email,
        full_name=payload.full_name,
        hashed_password=get_password_hash(payload.password),
        role=payload.role,
        client_id=payload.client_id,
        timezone=payload.timezone,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    log_audit(db, current_user, "create_user", "user", user.id, details={"role": user.role})
    db.commit()
    return user


@router.patch("/users/{user_id}/toggle-active", response_model=UserOut)
def toggle_user_active(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("super_admin")),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="Cannot deactivate your own account.")
    user.is_active = not user.is_active
    log_audit(db, current_user, "toggle_user_active", "user", user.id, details={"is_active": user.is_active})
    db.commit()
    db.refresh(user)
    return user
