"""Consolidated dashboard API endpoint serving real pre-aggregated EDA and ML metrics."""

from fastapi import APIRouter
from backend.app.schemas.base import ApiResponse
from backend.app.schemas.dashboard import DashboardResponse
from backend.app.services.dashboard_service import dashboard_service

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])


@router.get(
    "",
    response_model=ApiResponse[DashboardResponse],
    summary="Consolidated EDA & ML Dashboard Data",
    description="Returns real aggregated time-series, futures basis/rollover/term-structure, final-day option chain with Black-Scholes IV, correlation matrix, and Notebook 06 ML outputs.",
)
async def get_dashboard() -> ApiResponse[DashboardResponse]:
    data = dashboard_service.get_dashboard()
    return ApiResponse(data=data, message="Dashboard data retrieved successfully")
