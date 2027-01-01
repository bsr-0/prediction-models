#!/usr/bin/env python3
"""Turn a weekly-refit backtest into the walkforward_{season}.json the site reads.

Input is the *_predictions.csv written by nfl-player-projections'
scripts/run_ts_backtest.py. The metrics .json beside it supplies the model type.

    python scripts/export_walkforward.py PATH/ts_backtest_2025_..._predictions.csv OUT_DIR
"""
import argparse
import csv
import json
import math
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

POSITIONS = ("QB", "RB", "WR", "TE")
REGULAR_SEASON_WEEKS = 18


def metrics(rows):
    errors = [r["predicted"] - r["actual"] for r in rows]  # positive = projected high
    n = len(errors)
    out = {
        "n": n,
        "mae": round(sum(map(abs, errors)) / n, 3),
        "rmse": round(math.sqrt(sum(e * e for e in errors) / n), 3),
        "bias": round(sum(errors) / n, 3),
    }
    # Baseline: the player's average in earlier weeks of this season, compared
    # with the model on exactly the same players.
    seen = [r for r in rows if r["prior_avg"] is not None]
    if seen:
        out["baseline_mae"] = round(sum(abs(r["prior_avg"] - r["actual"]) for r in seen) / len(seen), 3)
        out["mae_vs_baseline_rows"] = round(sum(abs(r["predicted"] - r["actual"]) for r in seen) / len(seen), 3)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("predictions", type=Path)
    ap.add_argument("out_dir", type=Path)
    args = ap.parse_args()

    meta_path = args.predictions.with_name(args.predictions.name.replace("_predictions.csv", ".json"))
    meta = json.loads(meta_path.read_text())
    if not meta.get("diagnostics", {}).get("model_refit_per_week"):
        raise SystemExit(f"{meta_path.name} does not say the model was refit each week")

    rows = []
    with args.predictions.open(newline="") as fh:
        for r in csv.DictReader(fh):
            # Skip players who did not play, and playoff weeks.
            if not r["actual"] or not r["predicted"] or int(r["week"]) > REGULAR_SEASON_WEEKS:
                continue
            if r.get("is_active") == "0":
                continue
            rows.append({"week": int(r["week"]), "player": r["player_id"], "position": r["position"],
                         "predicted": float(r["predicted"]), "actual": float(r["actual"])})
    if not rows:
        raise SystemExit("no scored rows found")

    history = defaultdict(list)
    weeks = []
    for week in sorted({r["week"] for r in rows}):
        current = [r for r in rows if r["week"] == week]
        for r in current:
            past = history[r["player"]]
            r["prior_avg"] = sum(past) / len(past) if past else None
        entry = {"week": week, **metrics(current)}
        entry["by_position"] = {p: metrics([r for r in current if r["position"] == p])
                                for p in POSITIONS if any(r["position"] == p for r in current)}
        weeks.append(entry)
        for r in current:
            history[r["player"]].append(r["actual"])

    season = meta["season"]
    out = args.out_dir / f"walkforward_{season}.json"
    out.write_text(json.dumps({
        "season": season,
        "model": meta.get("model_type", "unknown"),
        "generated_at": meta.get("backtest_date") or datetime.now(timezone.utc).isoformat(),
        "weeks": weeks,
    }))
    print(f"wrote {out} ({len(weeks)} weeks, model {meta.get('model_type', 'unknown')})")


if __name__ == "__main__":
    main()
