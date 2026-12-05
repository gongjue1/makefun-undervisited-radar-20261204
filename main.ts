// Undervisited Radar — offline forecaster for the make.fun bounty
// "Undervisited Radar: Rank the Next Roblox Breakout".
//
// Reads one snapshot (/input/<id>.in, or argv[2] for local runs) and writes
// {"ranked": [...]} to /output/<id>.out (or argv[3]).
//
// Method (tuned on the kit's 12 public practice snapshots):
//  - Robust level L: median of the last 5 non-zero daily counts (a single
//    spike day cannot inflate it); a spike day is dropped from the level.
//  - Growth: Theil-Sen slope of log(daily+1) over the last 7 non-zero days,
//    capped at +0.25/day. New launches (<=4 non-zero days) get their
//    projected gain discounted: a launch that already faded on its last day
//    is discounted again — launches are a lottery, steady growers are not.
//  - Projection: daily visits grow at the fitted rate for 15 days, then
//    decay 5% a day; the 30-day total is visits + projected gain, nudged by
//    the favorites share (staying power shows, noisily, in favorites).
//  - Empty gate: when the whole platform is shrinking (total daily visits
//    of the last 3 days < 1.09x the first 3) AND established games are
//    declining, the week is a no-breakout week: output [] (any pick scores 0).
//  - Otherwise rank by projected 30-day total and keep every game projected
//    to reach >= 60,000 visits, at most 10, likeliest first — but no more
//    than the week's pick cap (2 quiet / 4 normal / 10 viral, from the
//    share of fast growers and the established games' median slope): the
//    score divides by max(#picks, #breakouts), so extra picks in a quiet
//    week cost more than they can earn.
//
// Deterministic: no randomness, no clock, no network. Pure arithmetic, so
// two runs write identical bytes. Runs in milliseconds on 340 games.

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";

const G_CAP = 0.25;
const HORIZON = 15;
const DECAY = 0.95;
const SPIKE = 4.0;
const T_INCLUDE = 60000;
const E_EMPTY = 60000;
const RATIO_GATE = 1.09;
const SLOPE_GATE = -0.02;
const LAUNCH_DISC = 0.6;
const MOM_DISC = 0.5;

type Game = {
  id: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
};

function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y);
  const n = s.length;
  if (n === 0) return 0;
  return n % 2 === 1 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

function theilSen(xs: number[], ys: number[]): number {
  const slopes: number[] = [];
  for (let i = 0; i < xs.length; i++) {
    for (let j = i + 1; j < xs.length; j++) {
      if (xs[j] !== xs[i]) slopes.push((ys[j] - ys[i]) / (xs[j] - xs[i]));
    }
  }
  return slopes.length ? median(slopes) : 0;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}

// Projected 30-day total visits for one game (ports the tuned model exactly).
function project(g: Game): { total: number; slope: number } {
  const d = g.daily_visits;
  let nzIdx: number[] = [];
  for (let i = 0; i < d.length; i++) if (d[i] > 0) nzIdx.push(i);
  let nz: number[] = nzIdx.map((i) => d[i]);
  if (nz.length === 0) return { total: g.visits, slope: 0 };
  const last3 = nz.slice(-3);
  const rest = nz.length > 3 ? nz.slice(0, -3) : nz;
  const base = rest.length ? median(rest) : median(nz);
  const spike =
    base > 0 && Math.max(...last3) > SPIKE * base && nz.length >= 4;
  if (spike) {
    const keep = nz.filter((x) => x <= SPIKE * base);
    if (keep.length >= 2) {
      nz = keep;
      nzIdx = nzIdx.slice(0, keep.length);
    }
  }
  const tail = nz.slice(-5);
  let level =
    nz.length >= 5
      ? median(tail)
      : nz.slice(-3).reduce((a, b) => a + b, 0) / Math.min(3, nz.length);
  if (level <= 0) level = nz.reduce((a, b) => a + b, 0) / nz.length;
  const win = nzIdx.slice(-7);
  const wvals = win.map((i) => d[i]);
  const xs = win.map((_, k) => k);
  const ys = wvals.map((x) => Math.log(x + 1));
  let slope = win.length >= 3 ? theilSen(xs, ys) : 0;
  slope = clamp(slope, -0.05, G_CAP);
  const fav = g.favorites / Math.max(1, g.visits);
  const q = clamp(fav / 0.05, 0.5, 2.5);
  let gain = 0;
  for (let t = 1; t <= 30; t++) {
    const lvl =
      t <= HORIZON
        ? level * (1 + slope) ** t
        : level * (1 + slope) ** HORIZON * DECAY ** (t - HORIZON);
    gain += lvl;
  }
  gain *= 0.85 + 0.15 * q;
  return { total: g.visits + gain, slope };
}

function platformRatio(games: Game[]): number {
  let first = 0;
  let last = 0;
  for (const g of games) {
    const d = g.daily_visits;
    for (let i = 0; i < Math.min(3, d.length); i++) first += d[i];
    for (let i = Math.max(0, d.length - 3); i < d.length; i++) last += d[i];
  }
  return last / Math.max(1, first);
}

function logSlope(g: Game): number {
  const d = g.daily_visits;
  const nz = d.map((x, i) => (x > 0 ? i : -1)).filter((i) => i >= 0);
  if (nz.length < 3) return 0;
  const win = nz.slice(-7);
  const ys = win.map((i) => Math.log(d[i] + 1));
  return theilSen(win.map((_, k) => k), ys);
}

function medianEstablishedSlope(games: Game[]): number {
  const slopes: number[] = [];
  for (const g of games) {
    if (g.visits < 25000) continue;
    const d = g.daily_visits;
    const nz = d.map((x, i) => (x > 0 ? i : -1)).filter((i) => i >= 0);
    if (nz.length >= 7) slopes.push(logSlope(g));
  }
  return slopes.length ? median(slopes) : 0;
}

// Week-type pick cap. The score's denominator is max(#picks, #breakouts),
// so over-picking in a quiet week (2-4 breakouts) is heavily penalised
// while in a viral week (11-18) the denominator is fixed at 10 ranks.
// The simulation's week kinds show in the data (RULES): a viral week has
// the platform drifting up and many games growing fast; a quiet week has
// few fast growers. f05 = share of eligible games whose log-slope exceeds
// +0.05/day separates the kinds in the practice set (quiet <=0.234,
// normal 0.260-0.309, viral >=0.374), with the established-games median
// slope as a second signal (viral >=+0.017). Caps 2/4/10 sit in the
// middle of each kind's breakout range; a misclassified week still scores
// at or above the uncapped version.
function weekPickCap(games: Game[]): number {
  const elig = games.filter((g) => g.visits < 25000);
  if (!elig.length) return 10;
  const fast = elig.filter((g) => logSlope(g) > 0.05).length;
  const f05 = fast / elig.length;
  const mS = medianEstablishedSlope(games);
  if (mS >= 0.012 || f05 >= 0.3) return 10; // viral week
  if (f05 >= 0.24 || mS >= -0.005) return 4; // normal week
  return 2; // quiet week
}

function rank(snapshot: { games: Game[] }): string[] {
  const games = snapshot.games;
  // No-breakout week gate: platform shrinking and established games declining.
  if (
    platformRatio(games) < RATIO_GATE &&
    medianEstablishedSlope(games) < SLOPE_GATE
  ) {
    return [];
  }
  const scored: { proj: number; id: string }[] = [];
  for (const g of games) {
    if (g.visits >= 25000) continue;
    const { total } = project(g);
    let proj = total;
    const nzVals = g.daily_visits.filter((x) => x > 0);
    if (nzVals.length <= 4) {
      proj = g.visits + (proj - g.visits) * LAUNCH_DISC;
      if (nzVals.length >= 2 && nzVals[nzVals.length - 1] < nzVals[nzVals.length - 2]) {
        proj = g.visits + (proj - g.visits) * MOM_DISC;
      }
    }
    scored.push({ proj, id: g.id });
  }
  scored.sort((a, b) => (b.proj - a.proj) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (!scored.length || scored[0].proj < E_EMPTY) return [];
  const cap = weekPickCap(games);
  return scored
    .filter((s) => s.proj >= T_INCLUDE)
    .slice(0, cap)
    .map((s) => s.id);
}

function main(): void {
  let inPath: string;
  let outPath: string;
  if (process.argv.length >= 4) {
    inPath = process.argv[2];
    outPath = process.argv[3];
  } else {
    const files = readdirSync("/input").filter((f) => f.endsWith(".in")).sort();
    if (!files.length) {
      writeFileSync("/output/empty.out", JSON.stringify({ ranked: [] }));
      return;
    }
    const id = files[0].slice(0, -3);
    inPath = `/input/${files[0]}`;
    outPath = `/output/${id}.out`;
  }
  const snapshot = JSON.parse(readFileSync(inPath, "utf8"));
  const ranked = rank(snapshot);
  mkdirSync(outPath.slice(0, outPath.lastIndexOf("/")), { recursive: true });
  writeFileSync(outPath, JSON.stringify({ ranked }) + "\n");
}

main();
