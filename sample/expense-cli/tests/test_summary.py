from expense.cli import main


def test_total_all(expenses, capsys):
    assert main(["summary", str(expenses)]) == 0
    assert capsys.readouterr().out.strip() == "65.50"


def test_total_by_category(expenses, capsys):
    assert main(["summary", str(expenses), "--category", "food"]) == 0
    assert capsys.readouterr().out.strip() == "25.50"
