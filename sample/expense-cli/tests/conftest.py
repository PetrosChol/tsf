from pathlib import Path

import pytest

CSV = """date,category,amount
2026-10-03,food,12.50
2026-11-01,food,8.25
2026-11-15,travel,40.00
2026-11-20,food,4.75
"""


@pytest.fixture
def expenses(tmp_path: Path) -> Path:
    p = tmp_path / "expenses.csv"
    p.write_text(CSV, encoding="utf-8")
    return p
