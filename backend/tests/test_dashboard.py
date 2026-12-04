"""Tests for the consolidated /api/v1/dashboard endpoint."""

from fastapi.testclient import TestClient


def test_dashboard_endpoint(client: TestClient) -> None:
    """Consolidated dashboard endpoint should return real historical EDA and ML metrics."""
    response = client.get("/api/v1/dashboard")
    assert response.status_code == 200
    payload = response.json()
    assert payload["success"] is True

    data = payload["data"]
    assert data["sample"] is False
    assert data["stats"]["days"] == 1421
    assert data["stats"]["totalRecords"] > 2_500_000
    assert data["spot"] > 20_000
    assert len(data["weekly"]) > 250
    assert len(data["monthly"]) > 60
    assert len(data["basisDaily"]) == 250
    assert len(data["rollover"]) == 24
    assert len(data["term"]) == 3
    assert len(data["chain"]) == 31
    assert len(data["surface"]) >= 5
    assert len(data["smile"]) >= 2
    assert len(data["corrNames"]) == 6
    assert data["ml"]["demo"] is False
    assert data["ml"]["selectedModel"] == "Extra Trees"
    assert len(data["ml"]["models"]) == 7
    assert data["ml"]["testRows"] == 117
    assert len(data["ml"]["confusion"]) == 3
