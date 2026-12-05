"""Consolidated real-data computation service for the EDA dashboard frontend."""

import math
from typing import Optional
import numpy as np
import pandas as pd

from backend.app.schemas.dashboard import (
    BasisDailyPoint,
    ChainStrikePoint,
    DashboardLastPoint,
    DashboardResponse,
    DashboardStats,
    DayOfWeekStat,
    MLData,
    MLFeatureBar,
    MLModelBar,
    MonthlyReturnPoint,
    PainRow,
    QuadPoint,
    RolloverPoint,
    SmileSeries,
    TermStructureSeries,
    TurnoverSlice,
    VolScatterPoint,
    WeeklyPoint,
)
from backend.app.services.data_service import data_service
from backend.app.services.ml_service import ml_service


def _finite(val: float, default: Optional[float] = 0.0) -> Optional[float]:
    if val is None or (isinstance(val, float) and (math.isnan(val) or math.isinf(val))):
        return default
    return float(val)


def _norm_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def _bs_price(S: float, K: float, T: float, r: float, sigma: float, is_call: bool = True) -> float:
    if T <= 0 or sigma <= 0:
        return max(0.0, S - K) if is_call else max(0.0, K - S)
    sqrt_t = math.sqrt(T)
    d1 = (math.log(S / K) + (r + 0.5 * sigma * sigma) * T) / (sigma * sqrt_t)
    d2 = d1 - sigma * sqrt_t
    if is_call:
        return S * _norm_cdf(d1) - K * math.exp(-r * T) * _norm_cdf(d2)
    return K * math.exp(-r * T) * _norm_cdf(-d2) - S * _norm_cdf(-d1)


def _implied_vol(price: float, S: float, K: float, T: float, r: float = 0.065, is_call: bool = True) -> Optional[float]:
    intrinsic = max(0.0, S - K * math.exp(-r * T)) if is_call else max(0.0, K * math.exp(-r * T) - S)
    if price <= intrinsic + 1e-4 or T <= 0 or S <= 0 or K <= 0:
        return None
    lo, hi = 0.01, 2.5
    for _ in range(45):
        mid = 0.5 * (lo + hi)
        if _bs_price(S, K, T, r, mid, is_call) > price:
            hi = mid
        else:
            lo = mid
    val = 0.5 * (lo + hi) * 100.0
    return round(val, 2) if 1.0 < val < 150.0 else None


class DashboardService:
    """Computes and caches the consolidated real EDA dashboard payload."""

    def __init__(self) -> None:
        self._cached_dashboard: Optional[DashboardResponse] = None

    def get_dashboard(self) -> DashboardResponse:
        if self._cached_dashboard is not None:
            return self._cached_dashboard

        fut_raw = data_service.get_futures_data().sort_values(["Date", "Expiry"])
        daily_f = data_service.get_daily_futures().sort_values("Date").reset_index(drop=True)
        daily_o = data_service.get_daily_options_comparison().sort_values("Date").reset_index(drop=True)

        merged = (
            pd.merge(
                daily_f[
                    [
                        "Date",
                        "Close",
                        "Underlying_Value",
                        "Contracts",
                        "Turnover_Lakhs",
                        "Open_Interest",
                        "OI_Change_Pct",
                        "Return",
                    ]
                ],
                daily_o[
                    [
                        "Date",
                        "CE_Contracts",
                        "PE_Contracts",
                        "Total_Contracts",
                        "CE_Turnover",
                        "PE_Turnover",
                        "CE_Premium_Turnover",
                        "PE_Premium_Turnover",
                        "PCR_OI",
                    ]
                ],
                on="Date",
                how="inner",
            )
            .sort_values("Date")
            .reset_index(drop=True)
        )

        merged["log_ret"] = np.log(merged["Close"] / merged["Close"].shift(1))
        merged["rv20"] = merged["log_ret"].rolling(20).std() * math.sqrt(252) * 100.0
        merged["rv60"] = merged["log_ret"].rolling(60).std() * math.sqrt(252) * 100.0
        merged["rvFwd"] = merged["rv20"].shift(-20)
        merged["total_all_contracts"] = merged["Contracts"] + merged["Total_Contracts"]

        # Weekly series: weekly average volume (millions), week-end close/oi/pcr/rv
        merged["vol_5d_avg_m"] = merged["total_all_contracts"].rolling(5, min_periods=1).mean() / 1e6
        weekly_df = merged.iloc[::5].copy()
        if weekly_df.iloc[-1]["Date"] != merged.iloc[-1]["Date"]:
            weekly_df = pd.concat([weekly_df, merged.iloc[[-1]]], ignore_index=True)

        weekly = [
            WeeklyPoint(
                d=str(r["Date"].date()),
                c=round(float(r["Close"]), 2),
                vol=round(float(r["vol_5d_avg_m"]), 2),
                oi=round(float(r["Open_Interest"]) / 1e5, 2),
                pcr=round(float(r["PCR_OI"]), 3) if pd.notna(r["PCR_OI"]) else 1.0,
                rv=round(float(r["rv20"]), 2) if pd.notna(r["rv20"]) else None,
                rv60=round(float(r["rv60"]), 2) if pd.notna(r["rv60"]) else None,
            )
            for _, r in weekly_df.iterrows()
        ]

        # Monthly returns (calendar months from prior month close to month last close)
        merged["ym"] = merged["Date"].dt.to_period("M")
        monthly_points: list[MonthlyReturnPoint] = []
        prev_close: Optional[float] = None
        for ym, grp in merged.groupby("ym", sort=True):
            start_px = prev_close if prev_close is not None else float(grp.iloc[0]["Close"])
            end_px = float(grp.iloc[-1]["Close"])
            ret_pct = ((end_px / start_px) - 1.0) * 100.0 if start_px > 0 else 0.0
            monthly_points.append(
                MonthlyReturnPoint(y=int(ym.year), m=int(ym.month) - 1, ret=round(ret_pct, 2))
            )
            prev_close = end_px

        # Turnover shares: Futures notional turnover vs CE & PE premium turnover (sums cleanly to 100.0%)
        fut_turn = float(merged["Turnover_Lakhs"].sum())
        ce_prem = float(merged["CE_Premium_Turnover"].sum())
        pe_prem = float(merged["PE_Premium_Turnover"].sum())
        tot_turn = fut_turn + ce_prem + pe_prem
        fut_pct = round((fut_turn / tot_turn) * 100.0, 1)
        ce_pct = round((ce_prem / tot_turn) * 100.0, 1)
        pe_pct = round(100.0 - fut_pct - ce_pct, 1)
        turnover = [
            TurnoverSlice(name="Index futures", val=fut_pct),
            TurnoverSlice(name="Call options (premium)", val=ce_pct),
            TurnoverSlice(name="Put options (premium)", val=pe_pct),
        ]

        # Futures basis (last 250 trading days where Underlying Value exists)
        near_fut = fut_raw.groupby("Date", as_index=False).first().sort_values("Date")
        near_valid = near_fut.dropna(subset=["Underlying Value", "Close"]).copy()
        near_valid["basis_pts"] = near_valid["Close"] - near_valid["Underlying Value"]
        near_valid["basis_pct"] = (near_valid["basis_pts"] / near_valid["Underlying Value"]) * 100.0
        near_last = near_valid.tail(250)
        basis_daily = [
            BasisDailyPoint(
                d=str(r["Date"].date()),
                basis=round(float(r["basis_pct"]), 3),
                basisPts=round(float(r["basis_pts"]), 2),
            )
            for _, r in near_last.iterrows()
        ]

        # Average annualised carry across valid non-expiry near contracts
        near_dte = near_valid.copy()
        near_dte["dte"] = (near_dte["Expiry"] - near_dte["Date"]).dt.days
        near_dte = near_dte[near_dte["dte"] >= 3]
        avg_basis_ann = float((near_dte["basis_pct"] * (365.0 / near_dte["dte"])).mean())

        # Futures rollover % across last 24 expiry days
        rollover_all: list[RolloverPoint] = []
        for dt, grp in fut_raw.groupby("Date", sort=True):
            grp_s = grp.sort_values("Expiry")
            if len(grp_s) >= 2 and grp_s.iloc[0]["Expiry"] == dt:
                tot_oi = float(grp_s["Open Int"].sum())
                nxt_oi = float(grp_s.iloc[1:]["Open Int"].sum())
                if tot_oi > 0:
                    rollover_all.append(
                        RolloverPoint(k=dt.strftime("%Y-%m"), val=round((nxt_oi / tot_oi) * 100.0, 2))
                    )
        rollover = rollover_all[-24:]

        # Term structure on 3 days (calm, median, stressed by 20-day RV)
        counts_per_day = fut_raw.dropna(subset=["Underlying Value", "Close"]).groupby("Date").size()
        valid_ts_dates = counts_per_day[counts_per_day >= 3].index
        ts_candidates = merged[merged["Date"].isin(valid_ts_dates) & merged["rv20"].notna()].sort_values("rv20")
        term_list: list[TermStructureSeries] = []
        for label, frac in [("Calm day", 0.05), ("Median day", 0.5), ("Stressed day", 0.97)]:
            row_sel = ts_candidates.iloc[int(frac * (len(ts_candidates) - 1))]
            dt_sel = row_sel["Date"]
            contracts = fut_raw[fut_raw["Date"] == dt_sel].sort_values("Expiry").head(3)
            pts = []
            for _, c in contracts.iterrows():
                dte = max(1, int((c["Expiry"] - dt_sel).days))
                ann_prem = ((float(c["Close"]) - float(c["Underlying Value"])) / float(c["Underlying Value"])) * (365.0 / dte) * 100.0
                pts.append(round(ann_prem, 2))
            term_list.append(
                TermStructureSeries(
                    name=label,
                    date=str(dt_sel.date()),
                    rv=round(float(row_sel["rv20"]), 1),
                    pts=pts,
                )
            )

        # OI buildup quadrants (filter extreme contract-roll spikes cleanly within realistic range, keeping ~98% of days)
        quad: dict[str, list[QuadPoint]] = {
            "Long buildup": [],
            "Short covering": [],
            "Short buildup": [],
            "Long unwinding": [],
        }
        q_df = merged.dropna(subset=["Return", "OI_Change_Pct"])
        q_df = q_df[q_df["OI_Change_Pct"].between(-40.0, 40.0)]
        for _, r in q_df.iterrows():
            ret_val = float(r["Return"])
            oi_chg = float(r["OI_Change_Pct"])
            key = (
                "Long buildup"
                if ret_val >= 0 and oi_chg >= 0
                else "Short covering"
                if ret_val >= 0 and oi_chg < 0
                else "Short buildup"
                if ret_val < 0 and oi_chg >= 0
                else "Long unwinding"
            )
            quad[key].append(QuadPoint(x=round(ret_val, 3), y=round(oi_chg, 2), d=str(r["Date"].date())))

        # Last day option chain, max pain, and Black-Scholes IV smile/surface (lightweight predicate pushdown!)
        last_date = merged.iloc[-1]["Date"]
        last_date_str = str(last_date.date())
        calls_path = data_service.processed_dir / "calls_clean.parquet"
        puts_path = data_service.processed_dir / "puts_clean.parquet"
        opt_cols = ["Expiry", "Strike Price", "Close", "LTP", "Open Int", "No. of contracts", "Underlying Value"]

        c_last = pd.read_parquet(calls_path, columns=opt_cols, filters=[("Date", "==", pd.Timestamp(last_date))])
        p_last = pd.read_parquet(puts_path, columns=opt_cols, filters=[("Date", "==", pd.Timestamp(last_date))])

        spot = float(c_last["Underlying Value"].dropna().median())
        atm = int(round(spot / 100.0) * 100)

        c_strikes = (
            c_last[c_last["Strike Price"].between(atm - 1500, atm + 1500) & (c_last["Strike Price"] % 100 == 0)]
            .groupby("Strike Price")["Open Int"]
            .sum()
            / 1e5
        )
        p_strikes = (
            p_last[p_last["Strike Price"].between(atm - 1500, atm + 1500) & (p_last["Strike Price"] % 100 == 0)]
            .groupby("Strike Price")["Open Int"]
            .sum()
            / 1e5
        )
        all_strikes = sorted(set(range(atm - 1500, atm + 1501, 100)))
        chain = [
            ChainStrikePoint(
                k=int(k),
                call=round(float(c_strikes.get(float(k), 0.0)), 2),
                put=round(float(p_strikes.get(float(k), 0.0)), 2),
            )
            for k in all_strikes
        ]

        pain_rows: list[PainRow] = []
        for x in all_strikes:
            payout = sum(o.call * max(0, x - o.k) + o.put * max(0, o.k - x) for o in chain)
            pain_rows.append(PainRow(k=int(x), pain=round(payout, 2)))
        max_pain = min(pain_rows, key=lambda pr: pr.pain).k

        # IV Surface & Smile across real expiries on last_date
        active_exps = sorted(c_last["Expiry"].unique())
        # Pick expiries with good liquidity (~4d to 60d)
        surface_exps = [exp for exp in active_exps if 1 <= (exp - pd.Timestamp(last_date)).days <= 95][:6]
        exp_days = [int((exp - pd.Timestamp(last_date)).days) for exp in surface_exps]
        moneyness = [-0.06, -0.04, -0.02, 0.0, 0.02, 0.04, 0.06]

        def _extract_iv_row(exp_ts: pd.Timestamp, m_grid: list[float]) -> list[Optional[float]]:
            dte_d = (exp_ts - pd.Timestamp(last_date)).days
            T_yr = dte_d / 365.0
            r_rate = 0.065
            c_e = c_last[(c_last["Expiry"] == exp_ts) & (c_last["No. of contracts"] > 0)]
            p_e = p_last[(p_last["Expiry"] == exp_ts) & (p_last["No. of contracts"] > 0)]

            # Infer expiry spot equivalent via Put-Call Parity at ATM strike for smooth ATM join
            s_eff = spot
            cp_pair = pd.merge(
                c_e[["Strike Price", "Close"]],
                p_e[["Strike Price", "Close"]],
                on="Strike Price",
                suffixes=("_c", "_p"),
            ).dropna()
            if not cp_pair.empty and T_yr > 0:
                atm_pair = cp_pair.iloc[(cp_pair["Strike Price"] - spot).abs().argsort()[:1]].iloc[0]
                f_imp = float(atm_pair["Strike Price"]) + math.exp(r_rate * T_yr) * (
                    float(atm_pair["Close_c"]) - float(atm_pair["Close_p"])
                )
                cand_s = f_imp * math.exp(-r_rate * T_yr)
                if 0.9 * spot < cand_s < 1.1 * spot:
                    s_eff = cand_s

            ivs: list[Optional[float]] = []
            for m in m_grid:
                target_k = s_eff * (1.0 + m)
                is_call = m >= 0.0
                df_side = c_e if is_call else p_e
                if df_side.empty:
                    ivs.append(None)
                    continue
                cand = df_side.assign(dist=(df_side["Strike Price"] - target_k).abs()).sort_values("dist").head(3)
                iv_val = None
                for _, crow in cand.iterrows():
                    px = crow["Close"] if pd.notna(crow["Close"]) and crow["Close"] > 0 else crow["LTP"]
                    if pd.notna(px):
                        iv_val = _implied_vol(float(px), s_eff, float(crow["Strike Price"]), T_yr, r_rate, is_call)
                        if iv_val is not None:
                            break
                ivs.append(iv_val)
            return ivs

        surface = [_extract_iv_row(exp_ts, moneyness) for exp_ts in surface_exps]

        smile_m = [round(-0.06 + i * 0.01, 2) for i in range(13)]
        smile_pick = [surface_exps[0], surface_exps[len(surface_exps) // 2], surface_exps[-1]] if len(surface_exps) >= 3 else surface_exps
        smile = [
            SmileSeries(d=int((exp_ts - pd.Timestamp(last_date)).days), pts=_extract_iv_row(exp_ts, smile_m))
            for exp_ts in smile_pick
        ]

        # Extract ATM IV (prefer ~30d monthly or middle expiry)
        atm_idx = moneyness.index(0.0)
        atm_iv = next((row[atm_idx] for row in surface if row[atm_idx] is not None), None)

        # Thursday absolute returns
        thursdays = [
            round(abs(float(r["Return"])), 4)
            for _, r in merged.dropna(subset=["Return"]).iterrows()
            if r["Date"].day_of_week == 3
        ]

        # Daily returns & Volatility clustering scatter
        daily_returns = [round(float(r), 4) for r in merged["Return"].dropna().tolist()]
        vol_scatter_df = merged.dropna(subset=["rv20", "rvFwd"]).iloc[::2]
        vol_scatter = [
            VolScatterPoint(x=round(float(r["rv20"]), 2), y=round(float(r["rvFwd"]), 2))
            for _, r in vol_scatter_df.iterrows()
        ]

        # Day-of-week returns
        dow_stats: list[DayOfWeekStat] = []
        for wd in range(5):
            sub_wd = merged[merged["Date"].dt.day_of_week == wd]["Return"].dropna()
            dow_stats.append(
                DayOfWeekStat(
                    n=wd + 1,
                    mean=round(float(sub_wd.mean()), 4),
                    up=round(float((sub_wd > 0).mean() * 100.0), 1),
                )
            )

        # Daily Change Correlation Matrix
        corr_df = pd.DataFrame(
            {
                "NIFTY return": merged["Return"],
                "20d RV chg": merged["rv20"].diff(),
                "Futures OI chg": merged["OI_Change_Pct"],
                "Futures Vol chg": merged["Contracts"].pct_change() * 100.0,
                "Options Vol chg": merged["Total_Contracts"].pct_change() * 100.0,
                "PCR chg": merged["PCR_OI"].diff(),
            }
        ).replace([np.inf, -np.inf], np.nan).dropna()
        corr_names = list(corr_df.columns)
        corr_matrix = [[round(_finite(v, 0.0) or 0.0, 2) for v in row] for row in corr_df.corr().values.tolist()]

        # Real ML results from ml_service
        m_info = ml_service.get_model_info()
        m_metrics = ml_service.get_metrics()
        m_feat = ml_service.get_feature_importance()
        m_hist = ml_service.get_historical_predictions(limit=200, offset=0)

        audit_path = data_service.ml_dir / "target_audit.parquet"
        if audit_path.is_file():
            audit_df = pd.read_parquet(audit_path, columns=["Date", "Next_Session_Return"])
            ret_map = dict(
                zip(
                    pd.to_datetime(audit_df["Date"]).dt.strftime("%Y-%m-%d"),
                    audit_df["Next_Session_Return"].fillna(0.0),
                )
            )
        else:
            ret_map = dict(zip(merged["Date"].dt.strftime("%Y-%m-%d"), merged["Return"].fillna(0.0)))
        ml_models = [
            MLModelBar(
                name=m.model,
                acc=round(m.accuracy * 100.0, 1),
                balancedAcc=round(m.balanced_accuracy * 100.0, 1),
                macroF1=round(m.macro_f1, 4),
                logLoss=round(m.log_loss, 3),
                selected=(m.model == m_info.selected_model),
            )
            for m in m_metrics.validation_comparison
        ]
        ml_features = [
            MLFeatureBar(
                name=f.feature.replace("_", " "),
                importance=round(f.importance * 100.0, 2),
            )
            for f in m_feat.native_importance[:10]
        ]

        cm_rows = [[r.down, r.sideways, r.up] for r in m_hist.confusion_matrix]
        ml_data = MLData(
            demo=False,
            selectedModel=m_info.selected_model,
            testAccuracy=round(m_hist.recorded_accuracy * 100.0, 2),
            testMacroF1=round(m_hist.recorded_macro_f1, 4),
            testRows=m_hist.total_records,
            featureCount=m_info.feature_count,
            models=ml_models,
            features=ml_features,
            dates=[p.date for p in m_hist.predictions],
            netSignal=[round((p.probability_up - p.probability_down) * 100.0, 2) for p in m_hist.predictions],
            actualReturn=[round(float(ret_map.get(p.date, 0.0)), 2) for p in m_hist.predictions],
            actualDir=[p.actual_direction for p in m_hist.predictions],
            predictedDir=[p.predicted_direction for p in m_hist.predictions],
            confusion=cm_rows,
            confusionLabels=["Down (−1)", "Sideways (0)", "Up (+1)"],
        )

        # Record totals & KPIs
        counts = data_service.get_record_counts()
        total_records = counts["futures"] + counts["calls"] + counts["puts"]
        first_close = float(merged.iloc[0]["Close"])
        last_close = float(merged.iloc[-1]["Close"])
        last_rv = round(float(merged.iloc[-1]["rv20"]), 1)
        last_pcr = round(float(merged.iloc[-1]["PCR_OI"]), 2)
        near_last_dte = int(
            (fut_raw[fut_raw["Date"] == last_date].sort_values("Expiry").iloc[0]["Expiry"] - last_date).days
        )

        self._cached_dashboard = DashboardResponse(
            sample=False,
            lastDate=last_date_str,
            spot=round(spot, 2),
            atm=atm,
            last=DashboardLastPoint(
                d=last_date_str,
                c=round(last_close, 2),
                spot=round(spot, 2),
                rv=last_rv,
                atmIv=atm_iv,
                pcr=last_pcr,
                dte=max(0, near_last_dte),
            ),
            stats=DashboardStats(
                days=len(merged),
                totalRecords=total_records,
                ret=round(((last_close / first_close) - 1.0) * 100.0, 2),
                avgRv=round(float(merged["rv20"].mean()), 1),
                maxRv=round(float(merged["rv20"].max()), 1),
                atmIv=atm_iv,
                avgPcr=round(float(merged["PCR_OI"].mean()), 2),
                avgBasis=round(avg_basis_ann, 2),
            ),
            weekly=weekly,
            monthly=monthly_points,
            turnover=turnover,
            basisDaily=basis_daily,
            rollover=rollover,
            term=term_list,
            quad=quad,
            chain=chain,
            maxPain=max_pain,
            painRows=pain_rows,
            expiries=exp_days,
            moneyness=moneyness,
            surface=surface,
            smileM=smile_m,
            smile=smile,
            thursdays=thursdays,
            dailyReturns=daily_returns,
            volScatter=vol_scatter,
            dow=dow_stats,
            corrNames=corr_names,
            corr=corr_matrix,
            ml=ml_data,
        )
        return self._cached_dashboard


dashboard_service = DashboardService()
