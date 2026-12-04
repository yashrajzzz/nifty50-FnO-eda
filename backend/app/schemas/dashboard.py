"""Pydantic response schemas for the consolidated static frontend EDA dashboard."""

from typing import Optional
from pydantic import BaseModel, Field


class DashboardLastPoint(BaseModel):
    d: str
    c: float
    spot: float
    rv: float
    atmIv: Optional[float] = None
    pcr: float
    dte: int


class DashboardStats(BaseModel):
    days: int
    totalRecords: int
    ret: float
    avgRv: float
    maxRv: float
    atmIv: Optional[float] = None
    avgPcr: float
    avgBasis: float


class WeeklyPoint(BaseModel):
    d: str
    c: float
    vol: float
    oi: float
    pcr: float
    rv: Optional[float] = None
    rv60: Optional[float] = None


class MonthlyReturnPoint(BaseModel):
    y: int
    m: int
    ret: float


class BasisDailyPoint(BaseModel):
    d: str
    basis: float
    basisPts: float


class RolloverPoint(BaseModel):
    k: str
    val: float


class TermStructureSeries(BaseModel):
    name: str
    date: str
    rv: float
    pts: list[float]


class QuadPoint(BaseModel):
    x: float
    y: float
    d: str


class ChainStrikePoint(BaseModel):
    k: int
    call: float
    put: float


class PainRow(BaseModel):
    k: int
    pain: float


class SmileSeries(BaseModel):
    d: int
    pts: list[Optional[float]]


class DayOfWeekStat(BaseModel):
    n: int
    mean: float
    up: float


class TurnoverSlice(BaseModel):
    name: str
    val: float


class VolScatterPoint(BaseModel):
    x: float
    y: float


class MLModelBar(BaseModel):
    name: str
    acc: float
    balancedAcc: float
    macroF1: float
    logLoss: float
    selected: bool = False


class MLFeatureBar(BaseModel):
    name: str
    importance: float


class MLData(BaseModel):
    demo: bool = False
    selectedModel: str
    testAccuracy: float
    testMacroF1: float
    testRows: int
    featureCount: int
    models: list[MLModelBar]
    features: list[MLFeatureBar]
    dates: list[str]
    netSignal: list[float]
    actualReturn: list[float]
    actualDir: list[int]
    predictedDir: list[int]
    confusion: list[list[int]]
    confusionLabels: list[str]


class DashboardResponse(BaseModel):
    sample: bool = False
    lastDate: str
    spot: float
    atm: int
    last: DashboardLastPoint
    stats: DashboardStats
    weekly: list[WeeklyPoint]
    monthly: list[MonthlyReturnPoint]
    turnover: list[TurnoverSlice]
    basisDaily: list[BasisDailyPoint]
    rollover: list[RolloverPoint]
    term: list[TermStructureSeries]
    quad: dict[str, list[QuadPoint]]
    chain: list[ChainStrikePoint]
    maxPain: int
    painRows: list[PainRow]
    expiries: list[int]
    moneyness: list[float]
    surface: list[list[Optional[float]]]
    smileM: list[float]
    smile: list[SmileSeries]
    thursdays: list[float]
    dailyReturns: list[float]
    volScatter: list[VolScatterPoint]
    dow: list[DayOfWeekStat]
    corrNames: list[str]
    corr: list[list[float]]
    ml: MLData
