// The whole frontend. It only reads JSON that the two model repos publish in
// their docs/data folders; nothing is computed here beyond display.
"use strict";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};
const getJSON = async (path) => {
  const r = await fetch(path, { cache: "no-cache" });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
};
const optional = (path) => getJSON(path).catch(() => null);
const fixed = (v, d = 1) => (v == null ? "—" : Number(v).toFixed(d));
const signed = (v) => {
  if (v == null) return "—";
  const r = Math.round(v * 10) / 10 || 0; // no "-0.0"
  return (r > 0 ? "+" : "") + r.toFixed(1);
};
const pct = (v) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const day = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

function tabs(box, items, active, pick) {
  box.replaceChildren(...items.map(([key, label]) => {
    const b = el("button", { type: "button", textContent: label, onclick: () => pick(key) });
    b.setAttribute("aria-pressed", key === active);
    return b;
  }));
}

function summary(box, pairs) {
  box.replaceChildren(...pairs.map(([k, v]) => el("div", {}, el("dt", { textContent: k }), el("dd", { textContent: v }))));
}

// ---------- NFL ----------
const nfl = { meta: null, week: null, pos: "All", q: "", limit: 10, source: null, sources: [], cache: {}, allWeeks: false };
const RECENT_WEEKS = 4; // weekly accuracy rows shown before "Show all weeks"

// First week whose last game kicked off under 12 hours ago or later.
function currentWeek(meta) {
  const last = meta.week_last_kickoff || {};
  return meta.weeks.find((w) => last[w] && Date.parse(last[w]) + 12 * 3600e3 > Date.now())
    ?? meta.weeks[meta.weeks.length - 1];
}

async function showWeek(week) {
  nfl.week = week;
  nfl.limit = 10;
  nfl.cache[week] ??= getJSON(`data/nfl/weekly_${nfl.meta.season}_wk${week}.json`);
  const rows = await nfl.cache[week].catch(() => null);
  if (nfl.week !== week) return; // a later click won
  renderPlayers(rows);
  renderResults();
}

async function renderPlayers(rows) {
  rows ??= await nfl.cache[nfl.week].catch(() => null);
  const weeks = nfl.meta.weeks;
  $("week-title").textContent = `Week ${nfl.week} projections`;
  $("prev").disabled = weeks.indexOf(nfl.week) <= 0;
  $("next").disabled = weeks.indexOf(nfl.week) >= weeks.length - 1;
  tabs($("positions"), ["All", "QB", "RB", "WR", "TE"].map((p) => [p, p]), nfl.pos, (p) => {
    nfl.pos = p; nfl.limit = 10; renderPlayers(); renderResults();
  });
  if (!rows) {
    $("players").replaceChildren(el("li", { textContent: "No projections for this week." }));
    $("more").hidden = true;
    return;
  }
  const ranked = rows
    .filter((r) => nfl.pos === "All" || r.position === nfl.pos)
    .sort((a, b) => b.predicted_points - a.predicted_points)
    .map((r, i) => ({ ...r, rank: i + 1 }));
  const q = nfl.q.trim().toLowerCase();
  const found = q ? ranked.filter((r) => `${r.name} ${r.team}`.toLowerCase().includes(q)) : ranked;
  // A game is scored once any player in it has an actual; anyone else in that
  // game without one did not play, so their range would read as still pending.
  const scored = new Set(rows.filter((r) => r.actual_points != null).map((r) => r.team));
  $("players").replaceChildren(...found.slice(0, nfl.limit).map((r) => {
    const game = `${r.position} · ${r.team} ${r.home_away === "away" ? "@ " : "vs "}${r.opponent}`;
    let under = "";
    if (r.actual_points != null) under = `actual ${fixed(r.actual_points)}`;
    else if (scored.has(r.team) || scored.has(r.opponent)) under = "didn’t play";
    else if (r.prediction_ci80_lower != null) under = `${Math.round(r.prediction_ci80_lower)}–${Math.round(r.prediction_ci80_upper)}`;
    return el("li", {},
      el("span", { className: "rank", textContent: r.rank }),
      el("div", { className: "who" }, el("b", { textContent: r.name }), el("span", { textContent: game })),
      el("div", { className: "num" }, el("b", { textContent: fixed(r.predicted_points) }), el("span", { textContent: under })));
  }));
  $("more").hidden = found.length <= nfl.limit;
}

// Each result set answers a different question, so each says what it is.
function resultSets(meta, replay, walk) {
  const sets = [];
  if (walk?.weeks?.length) sets.push({
    key: "walk", label: "Retrained weekly",
    note: `Model refitted before each week on earlier games only (${walk.model}). Run ${day(walk.generated_at)}.`,
    weeks: walk.weeks,
  });
  const toWeeks = (obj) => Object.entries(obj || {}).map(([w, r]) => ({ week: Number(w), ...r }));
  sets.push({
    key: "posted", label: "As posted",
    note: "What was committed before kickoff, scored afterward.",
    weeks: toWeeks(meta.week_results).map((r) => ({
      ...r,
      flag: r.snapshots?.some((s) => s.mode === "season_prorated") ? "season pace only"
        : r.games_final < 10 ? `only ${r.games_final} game${r.games_final === 1 ? "" : "s"}` : "",
    })),
    total: meta.track_record,
  });
  if (replay) sets.push({
    key: "replay", label: "Replay",
    note: "Today’s model rerun week by week. Fitted on earlier seasons, not retrained between weeks.",
    weeks: toWeeks(replay.week_results),
    total: replay.track_record,
  });
  return sets;
}

// Season totals: use the published ones, else weight each week by player count.
function totals(set, pos) {
  const pick = (r) => (pos === "All" ? r : r?.by_position?.[pos]);
  const given = pick(set.total);
  if (given) return given;
  const rows = set.weeks.map(pick).filter((r) => r?.n);
  const mean = (k) => {
    const have = rows.filter((r) => r[k] != null);
    const n = have.reduce((s, r) => s + r.n, 0);
    return n ? have.reduce((s, r) => s + r[k] * r.n, 0) / n : null;
  };
  return { mae: mean("mae"), bias: mean("bias"), coverage80: mean("coverage80") };
}

function renderResults() {
  const set = nfl.sources.find((s) => s.key === nfl.source);
  tabs($("sources"), nfl.sources.map((s) => [s.key, s.label]), nfl.source, (k) => { nfl.source = k; renderResults(); });
  $("source-note").textContent = set.note;
  const t = totals(set, nfl.pos);
  summary($("summary"), [["Avg miss, pts", fixed(t.mae)], ["Bias, pts", signed(t.bias)], ["In 80% range", pct(t.coverage80)]]);
  const rows = set.weeks
    .map((r) => ({ week: r.week, flag: r.flag, ...(nfl.pos === "All" ? r : r.by_position?.[nfl.pos]) }))
    .filter((r) => r.mae != null)
    .sort((a, b) => b.week - a.week);
  const max = Math.max(...rows.map((r) => r.mae), 1);
  // Keep the latest weeks up top so this week's projections stay near the top.
  $("weeks-more").hidden = nfl.allWeeks || rows.length <= RECENT_WEEKS;
  $("weeks").replaceChildren(...rows.slice(0, nfl.allWeeks ? rows.length : RECENT_WEEKS).map((r) => {
    const bar = el("span", { className: "bar" });
    bar.style.width = `${(r.mae / max) * 100}%`;
    const detail = [`bias ${signed(r.bias)}`, r.coverage80 != null && `${pct(r.coverage80)} in range`,
      r.baseline_mae != null && `model ${fixed(r.mae_vs_baseline_rows)} vs season-average guess ${fixed(r.baseline_mae)}`,
      `${r.n} players`, r.flag].filter(Boolean).join(" · ");
    const row = el("button", { type: "button", className: "row", onclick: () => { showWeek(r.week); $("projections").scrollIntoView(); $("projections").focus({ preventScroll: true }); } },
      el("span", { textContent: `Wk ${r.week}` }), bar, el("span", { className: "val", textContent: fixed(r.mae) }),
      el("span", { className: "sub", textContent: detail }));
    if (r.week === nfl.week) row.setAttribute("aria-current", "true");
    return row;
  }));
}

async function startNfl() {
  const meta = await getJSON("data/nfl/weekly_meta.json");
  const [replay, walk] = await Promise.all([
    optional(`data/nfl/weekly_replay_${meta.season}.json`),
    optional(`data/nfl/walkforward_${meta.season}.json`),
  ]);
  nfl.meta = meta;
  nfl.sources = resultSets(meta, replay, walk);
  nfl.source = nfl.sources[0].key;
  if (Date.now() - Date.parse(meta.generated_at) > 8 * 86400e3) {
    $("stale").textContent = `Projections made ${day(meta.generated_at)}.`;
    $("stale").hidden = false;
  }
  $("prev").onclick = () => showWeek(meta.weeks[meta.weeks.indexOf(nfl.week) - 1]);
  $("next").onclick = () => showWeek(meta.weeks[meta.weeks.indexOf(nfl.week) + 1]);
  $("search").oninput = (e) => { nfl.q = e.target.value; renderPlayers(); };
  $("more").onclick = () => { nfl.limit += 20; renderPlayers(); };
  $("weeks-more").onclick = () => { nfl.allWeeks = true; renderResults(); };
  await showWeek(currentWeek(meta));
}

// ---------- March Madness ----------
async function startMadness() {
  const d = await getJSON("data/madness/ml_backtest.json");
  const model = d.models.find((m) => m.key === d.production_key);
  const seed = d.models.find((m) => m.key === d.baseline_key);
  $("mm-note").textContent = `Game winners picked correctly across ${model.n_games.toLocaleString("en-US")} tournament games. `
    + "Each season is scored by a model trained on the other seasons, including later ones.";
  summary($("mm-summary"), [["Model", `${(model.accuracy * 100).toFixed(1)}%`], ["Better seed", `${(seed.accuracy * 100).toFixed(1)}%`]]);
  const years = d.per_year.filter((y) => y.year !== d.replay_year?.year).sort((a, b) => b.year - a.year);
  const best = Math.max(...years.map((y) => y.accuracy_model));
  let shown = 8;
  const draw = () => {
    $("seasons").replaceChildren(...years.slice(0, shown).map((y) => {
      const bar = el("span", { className: "bar" });
      bar.style.width = `${(y.accuracy_model / best) * 100}%`;
      return el("div", { className: "row" },
        el("span", { textContent: y.year }), bar, el("span", { className: "val", textContent: pct(y.accuracy_model) }),
        el("span", { className: "sub", textContent: `better seed ${pct(y.accuracy_seed)} · ${y.n_games} games` }));
    }));
    $("mm-more").hidden = shown >= years.length;
  };
  $("mm-more").onclick = () => { shown = years.length; draw(); };
  draw();
}

// ---------- shell ----------
function route() {
  const sport = location.hash === "#madness" ? "madness" : "nfl";
  for (const id of ["nfl", "madness"]) $(`view-${id}`).hidden = id !== sport;
  for (const a of document.querySelectorAll(".sports a")) {
    if (a.dataset.sport === sport) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
}
addEventListener("hashchange", route);
route();
startNfl().catch((e) => { console.error(e); $("weeks").textContent = "NFL data unavailable."; });
startMadness().catch((e) => { console.error(e); $("mm-note").textContent = "Results unavailable."; });
