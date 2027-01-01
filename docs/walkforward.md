# Weekly-retrained NFL results

The site shows a "Retrained weekly" view when `nfl-player-projections` has
`docs/data/walkforward_{season}.json`, where `{season}` matches
`weekly_meta.json` (2026 now). Until then the view is hidden.

## Producing it (needs the full database)

From `nfl-player-projections`, which already has an expanding-window backtester
that refits before every week:

    python scripts/run_ts_backtest.py --season 2026 --model ensemble

Pass `--model ensemble`: the default is ridge, which is not the served learner.

Then, from this repo, point the converter at the CSV it wrote:

    python scripts/export_walkforward.py \
      ../nfl-player-projections/data/backtest_results/ts_backtest_2026_<stamp>_predictions.csv \
      ../nfl-player-projections/docs/data

Commit the JSON there and run the "Deploy site" workflow.

## Check before trusting the numbers

The backtester is not identical to what serves the projections:

- it does not apply the season-pace blend;
- it uses its own feature step (`leakage_safe_features`) and, for the ensemble,
  no hyperparameter tuning;
- it produces no 80% range, so that figure shows as a dash.

## File shape

    {
      "season": 2026,
      "model": "ensemble",
      "generated_at": "ISO-8601",
      "weeks": [
        {"week": 1, "n": 335, "mae": 4.8, "rmse": 7.1, "bias": -2.0,
         "baseline_mae": 5.1, "mae_vs_baseline_rows": 4.7,
         "coverage80": 0.8,
         "by_position": {"QB": {"n": 35, "mae": 7.9, "rmse": 9.6, "bias": -4.6}}}
      ]
    }

`bias` is projected minus actual. The baseline fields and `coverage80` are
optional. The baseline is each player's average from earlier weeks of the season,
and `mae_vs_baseline_rows` is the model's miss on those same players.
