# Prediction Models Hub

One GitHub Pages frontend for two independently developed models. This repo
owns the pages; the model repos only supply data.

| Data in the site | Source repo | Files |
|------------------|-------------|-------|
| `data/nfl/`      | [`nfl-player-projections`](https://github.com/bsr-0/nfl-player-projections) | `docs/data/weekly_*.json`, optional `walkforward_*.json` |
| `data/madness/`  | [`march-madness-forecaster`](https://github.com/bsr-0/march-madness-forecaster) | `docs/data/ml_backtest.json` |

Live at https://bsr-0.github.io/prediction-models/

## How it works

`index.html`, `app.css` and `app.js` are the whole frontend, with no build step
or dependencies. `.github/workflows/deploy.yml` sparse-checks out each model
repo's `docs/data`, runs `scripts/build.sh` to assemble `_site/`, and deploys
it as a Pages artifact. Nothing is committed back here.

To publish weekly-retrained NFL results, see [`docs/walkforward.md`](docs/walkforward.md).

Deploys run on every push to `main` and on-demand (Actions → "Deploy site" →
Run workflow). Nothing runs on a schedule and the source repos do not trigger
the hub. After pushing new data to a source repo, run the workflow by hand to
publish it.

## Local preview

The source repos are cloned as siblings (git-ignored here):

```
nfl/nfl-player-projections/
madness/march-madness-forecaster/
```

```
scripts/build.sh && python3 -m http.server -d _site 8000
```
