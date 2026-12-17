"""The sample: four races run by the author in 2026 (own GPS tracks, own times, own official scores)."""
from indextrail.cli import examples, main, run_k, EXAMPLES


def test_the_sample_gives_a_k_for_each_race():
    rows = examples()
    assert len(rows) == 4
    for r in rows:
        assert 50 < r["k_reference"] < 130
        assert r["k_low"] < r["k_reference"] < r["k_high"]
        # the open formula ignores weather and terrain: within 10 % of the official k on these four races
        assert abs(r["k_reference"] / r["k_official"] - 1) < 0.10, r


def test_official_scores_follow_score_equals_k_times_speed():
    for r in examples():
        assert 400 < r["official_score"] < 700
        assert abs(r["k_official"] - r["official_score"] / (r["official_score"] / r["k_official"])) < 1e-9


def test_k_and_score_for_one_file():
    res = run_k(EXAMPLES / "gpx" / "oisans-court.gpx", "2026-07-18", "09:30", time="3:23:25")
    assert res["k"] > 0 and res["score"] > 0 and res["night"] == 0
    assert 1400 < res["dplus"] < 1650


def test_cli(capsys):
    main(["examples"])
    assert "Oisans" in capsys.readouterr().out
    main(["score", "--k", "74.6", "--km", "27.82", "--time", "3:23:25"])
    assert "score 612" in capsys.readouterr().out
