"""Contract, error-mapping, float-rejection, elasticity, and batch API tests."""

from __future__ import annotations

import json
from typing import Any

from fastapi.testclient import TestClient

from ui.api.app import app

client = TestClient(app)


def _sample_price_payload() -> dict[str, Any]:
    return {
        "term_sheet": {
            "isin": "TEST_API_01",
            "bond_type": "FIXED_BULLET",
            "currency": "INR",
            "face_value": "100000",
            "coupon_rate": "7.25",
            "coupon_rate_unit": "PERCENT",
            "frequency": 2,
            "day_count": "ACT/ACT_ICMA",
            "issue_date": "2025-01-15",
            "maturity_date": "2035-01-15",
            "end_of_month": True,
        },
        "settlement": {
            "mode": "EXPLICIT",
            "settlement_date": "2025-04-15",
            "business_day_convention": "MODIFIED_FOLLOWING",
            "calendar_mode": "WEEKEND",
        },
        "quote": {
            "quote_type": "YIELD",
            "value": "6.80",
            "yield_unit": "PERCENT",
            "compounding": "PERIODIC",
        },
        "cash_mode": {
            "enabled": True,
            "trade_nominal": "250000",
            "rounding_dp": 2,
            "rounding_mode": "HALF_EVEN",
        },
    }


def test_meta_and_session_average() -> None:
    res = client.get("/api/v1/meta")
    assert res.status_code == 200
    body = res.json()
    assert body["tier1_only"] is True
    assert len(body["supported_day_counts"]) == 8
    assert "FIXED_BULLET" in body["supported_instrument_types"]
    assert "ZERO_COUPON" in body["supported_instrument_types"]
    assert "duration_ms" in body and "git_sha" in body

    avg_res = client.post("/api/v1/metrics/average", json={"durations_ms": ["10.500", "20.500"]})
    assert avg_res.status_code == 200
    assert avg_res.json()["average_ms"] == "15.5"


def test_rejects_json_binary_floats_and_tier2_conventions() -> None:
    bad_float = _sample_price_payload()
    bad_float["term_sheet"]["coupon_rate"] = 7.25
    res_f = client.post("/api/v1/price", json=bad_float)
    assert res_f.status_code == 422
    assert res_f.json()["code"] == "FLOAT_INPUT_FORBIDDEN"

    bad_tier2 = _sample_price_payload()
    bad_tier2["term_sheet"]["is_callable"] = True
    res_t2 = client.post("/api/v1/price", json=bad_tier2)
    assert res_t2.status_code == 422
    assert res_t2.json()["code"] == "UNSUPPORTED_CONVENTION"

    bad_stub = _sample_price_payload()
    bad_stub["term_sheet"]["issue_date"] = "2025-02-01"
    res_stub = client.post("/api/v1/price", json=bad_stub)
    assert res_stub.status_code == 422
    assert res_stub.json()["code"] == "UNSUPPORTED_CONVENTION"

    # Negative dirty price target out of bounds
    bad_price = _sample_price_payload()
    bad_price["quote"] = {"quote_type": "DIRTY_PRICE", "value": "-5"}
    res_p = client.post("/api/v1/price", json=bad_price)
    assert res_p.status_code == 422
    assert res_p.json()["code"] == "PRICE_OUT_OF_BOUNDS"


def test_risk_scenario_and_cashflows_contracts() -> None:
    base = _sample_price_payload()
    r_risk = client.post(
        "/api/v1/risk",
        json={
            "term_sheet": base["term_sheet"],
            "settlement": base["settlement"],
            "quote": base["quote"],
        },
    )
    assert r_risk.status_code == 200
    risk_data = r_risk.json()
    assert risk_data["risk_contribution_supported"] is False
    assert "modified_duration" in risk_data and "convexity" in risk_data

    r_scen = client.post(
        "/api/v1/scenario/price-yield",
        json={
            "term_sheet": base["term_sheet"],
            "settlement": base["settlement"],
            "base_yield": "6.80",
            "yield_unit": "PERCENT",
            "num_points": 11,
        },
    )
    assert r_scen.status_code == 200
    assert len(r_scen.json()["points"]) == 11

    r_cf = client.post(
        "/api/v1/cashflows",
        json={"term_sheet": base["term_sheet"], "settlement": base["settlement"]},
    )
    assert r_cf.status_code == 200
    cf_data = r_cf.json()
    assert cf_data["event_count"] == 20
    assert cf_data["events"][-1]["status"] == "final"
    assert cf_data["per_cashflow_pv_supported"] is False


def test_elasticity_json_and_csv_plus_two_point_arc() -> None:
    # 2 points -> arc only, ols is null
    res2 = client.post(
        "/api/v1/elasticity",
        json={"observations": [{"price": "100", "quantity": "200"}, {"price": "110", "quantity": "160"}]},
    )
    assert res2.status_code == 200
    b2 = res2.json()
    assert b2["ols"] is None
    assert len(b2["arc_estimates"]) == 1
    assert "classification" not in b2["arc_estimates"][0]

    # CSV upload with elastic points
    csv_body = "price,quantity\n90,128.5\n94,117.2\n98,107.4\n102,98.8\n106,91.1\n110,84.3\n"
    res_csv = client.post(
        "/api/v1/elasticity",
        files={"file": ("elastic.csv", csv_body.encode("utf-8"), "text/csv")},
        data={"price_column": "price", "quantity_column": "quantity"},
    )
    assert res_csv.status_code == 200
    assert res_csv.json()["ols"]["classification"] == "ELASTIC"


def test_batch_validate_deterministic_workers_and_mixed_invalid_rows() -> None:
    rows = []
    for i in range(8):
        p = _sample_price_payload()
        p["term_sheet"]["isin"] = f"BATCH_{i:02d}"
        rows.append(
            {
                "row_index": i + 1,
                "term_sheet": p["term_sheet"],
                "settlement": p["settlement"],
                "quote": p["quote"],
            }
        )
    # Inject invalid stub row at row 9
    bad = _sample_price_payload()
    bad["term_sheet"]["isin"] = "BATCH_BAD"
    bad["term_sheet"]["stub_rule"] = "SHORT_FIRST"
    rows.append(
        {
            "row_index": 9,
            "term_sheet": bad["term_sheet"],
            "settlement": bad["settlement"],
            "quote": bad["quote"],
        }
    )

    val_res = client.post("/api/v1/batch/validate", json={"workers": 1, "rows": rows})
    assert val_res.status_code == 200
    assert val_res.json()["valid_count"] == 8
    assert val_res.json()["invalid_count"] == 1

    # Compare 1, 2, 4 workers determinism
    outputs = []
    for w in (1, 2, 4):
        run_res = client.post("/api/v1/batch", json={"workers": w, "rows": rows})
        assert run_res.status_code == 200
        job_id = run_res.json()["job_id"]
        res_tbl = client.get(f"/api/v1/batch/{job_id}/results?limit=50")
        assert res_tbl.status_code == 200
        outputs.append(res_tbl.json()["rows"])
    assert outputs[0] == outputs[1] == outputs[2]
    assert outputs[0][-1]["status"] == "ERROR"
    assert outputs[0][-1]["error_code"] == "UNSUPPORTED_CONVENTION"

    # Export JSON includes both OK and ERROR rows
    exp = client.get(f"/api/v1/batch/{job_id}/export?fmt=json")
    assert exp.status_code == 200
    assert len(json.loads(exp.text)["rows"]) == 9


def test_compact_decimal_presentation_preserves_exact_values() -> None:
    from decimal import Decimal
    from ui.api.serializer import format_compact_decimal

    assert format_compact_decimal(Decimal("9.1000000000000045"), max_dp=4, min_dp=2) == "9.10"
    assert format_compact_decimal(Decimal("6.8"), max_dp=4, min_dp=2) == "6.80"
    assert format_compact_decimal(Decimal("6.8125"), max_dp=4, min_dp=2) == "6.8125"

    p = _sample_price_payload()
    p["quote"] = {"quote_type": "CLEAN_PRICE", "value": "95", "yield_unit": "PERCENT", "compounding": "PERIODIC"}
    res_p = client.post("/api/v1/price", json=p)
    assert res_p.status_code == 200
    y = res_p.json()["yield"]
    assert "display_percent" in y
    assert len(y["percent"]) > len(y["display_percent"])

    res_r = client.post(
        "/api/v1/risk",
        json={"term_sheet": p["term_sheet"], "settlement": p["settlement"], "quote": p["quote"]},
    )
    assert res_r.status_code == 200
    rbody = res_r.json()
    assert "display" in rbody
    assert len(rbody["display"]["modified_duration"]) < len(rbody["modified_duration"])
