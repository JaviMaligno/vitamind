import { vitDHrs, getCurve, dateFromDoy, declination } from "./solar";
import { computeExposureFromCurve, type SkinType } from "./vitd";
import { ozoneColumn, synthesisThresholdElevation, uvIndex } from "./uv-model";

// Defaults used for the public page copy (Fitzpatrick III, arms+face, 1000 IU).
const DEFAULT_SKIN: SkinType = 3;
const DEFAULT_AREA = 0.25;
const DEFAULT_TARGET_IU = 1000;

/** March equinox, June solstice, September equinox, December solstice. */
export const REPRESENTATIVE_DOYS = [80, 172, 264, 355];

/**
 * Clear-sky noon UVI from which a day our model calls impossible can still touch
 * the threshold of 3 in a real forecast, so the copy says "not usually" instead
 * of "not possible".
 *
 * Open-Meteo's peak against ours, week of 2026-12-25: 3.0 vs 2.2 near Seville,
 * 2.9 vs 2.0 in Athens, 2.6 vs 1.7 in Madrid, 2.4 vs 1.4 in Rome, at most 1.0 vs
 * 0.4 in London. Softening all of them would be false for the last three. 1.85
 * sits in the gap between Denver (1.91) and Valencia (1.80), so no built-in city
 * is on a rounding edge.
 */
export const NEAR_THRESHOLD_UVI = 1.85;

function nearThreshold(lat: number, lon: number, doy: number, elevationM: number): boolean {
  const noonElevation = 90 - Math.abs(lat - declination(doy));
  return uvIndex(noonElevation, ozoneColumn(lat, lon, doy), elevationM) >= NEAR_THRESHOLD_UVI;
}

export interface CityYearProfile {
  /** vitDHrs for doy 1..365 at this latitude. */
  hoursByDay: number[];
  /** 1-12, months where synthesis is possible on most days. */
  possibleMonths: number[];
  /** 1-12, the complement of possibleMonths. */
  impossibleMonths: number[];
  allYear: boolean;
  neverPossible: boolean;
  /** Even the darkest day of the impossible months is near the threshold. */
  impossibleIsMarginal: boolean;
}

/**
 * Year-round synthesis profile for a place. A month counts as "possible" when
 * synthesis is achievable on at least half of its days — that keeps shoulder
 * months (a handful of viable days) out of the headline claim.
 *
 * The synthesis threshold is NOT a constant: total column ozone varies with
 * latitude, longitude and season, and altitude adds ~8% UV per km. So this needs
 * the city's real coordinates and elevation, not just its latitude. Sydney is the
 * clearest case — at sea level it loses June; at its real 58 m it keeps it.
 */
export function cityYearProfile(lat: number, lon: number, elevationM = 0): CityYearProfile {
  const hoursByDay = Array.from({ length: 365 }, (_, i) => {
    const doy = i + 1;
    return vitDHrs(lat, doy, synthesisThresholdElevation(lat, lon, doy, elevationM));
  });

  const daysPerMonth = Array.from({ length: 12 }, () => 0);
  const possibleDaysPerMonth = Array.from({ length: 12 }, () => 0);
  for (let doy = 1; doy <= 365; doy++) {
    const monthIndex = dateFromDoy(doy).getUTCMonth(); // 0-11
    daysPerMonth[monthIndex] += 1;
    if (hoursByDay[doy - 1] > 0) possibleDaysPerMonth[monthIndex] += 1;
  }

  const possibleMonths: number[] = [];
  const impossibleMonths: number[] = [];
  for (let m = 0; m < 12; m++) {
    if (possibleDaysPerMonth[m] * 2 >= daysPerMonth[m]) possibleMonths.push(m + 1);
    else impossibleMonths.push(m + 1);
  }

  const impossibleIsMarginal = impossibleMonths.length > 0 && hoursByDay.every((_, i) =>
    !impossibleMonths.includes(dateFromDoy(i + 1).getUTCMonth() + 1) || nearThreshold(lat, lon, i + 1, elevationM));

  return {
    hoursByDay,
    possibleMonths,
    impossibleMonths,
    allYear: impossibleMonths.length === 0,
    neverPossible: possibleMonths.length === 0,
    impossibleIsMarginal,
  };
}

/**
 * Given a set of 1-12 month numbers, returns the contiguous band as {start, end},
 * wrapping across the year boundary — southern-hemisphere cities have their
 * possible months split around January (e.g. [1,2,3,4,10,11,12] → Oct–Apr).
 * Returns null when the set is empty or covers all 12 months (no band to name).
 */
export function contiguousMonthRange(months: number[]): { start: number; end: number } | null {
  if (months.length === 0 || months.length === 12) return null;
  const set = new Set(months);
  const prev = (m: number) => (m === 1 ? 12 : m - 1);
  const next = (m: number) => (m === 12 ? 1 : m + 1);

  const start = months.find((m) => !set.has(prev(m)));
  if (start === undefined) return null;

  let end = start;
  while (set.has(next(end)) && next(end) !== start) end = next(end);
  return { start, end };
}

/**
 * A day only counts towards the exact-date window if it offers a meaningful
 * amount of viable sun. `vitDHrs` behaves like `acos` near the crossing, so the
 * hours on a boundary day can be arbitrarily small: without this floor the
 * reported date would be an artefact of where the continuous crossing instant
 * happens to fall inside a calendar day, not a day you could actually use.
 */
export const MIN_VIABLE_HOURS = 0.5;

/**
 * First and last day of the year (1-365) with at least `minHours` of viable sun,
 * wrapping across January for southern-hemisphere cities. Returns null when every
 * day qualifies or none does — there is no boundary to name.
 *
 * Safe to treat the viable set as a single contiguous band: solar declination is a
 * single-cycle sinusoid, so outside the tropics the noon elevation curve is
 * unimodal. Inside the tropics the curve is bimodal, but its dip stays above 43°,
 * far over any threshold this model produces.
 */
export function viableDateBoundaries(
  hoursByDay: number[],
  minHours: number = MIN_VIABLE_HOURS,
): { startDoy: number; endDoy: number } | null {
  const viable = hoursByDay.map((h) => h >= minHours);
  const n = viable.length;
  const count = viable.filter(Boolean).length;
  if (count === 0 || count === n) return null;

  // The band starts on the first viable day whose predecessor is not viable.
  const prev = (i: number) => (i === 0 ? n - 1 : i - 1);
  const next = (i: number) => (i === n - 1 ? 0 : i + 1);

  const start = viable.findIndex((v, i) => v && !viable[prev(i)]);
  let end = start;
  while (viable[next(end)] && next(end) !== start) end = next(end);

  return { startDoy: start + 1, endDoy: end + 1 };
}

export interface SeasonWindow {
  doy: number;
  /** 0-11, for Intl month formatting by the caller. */
  monthIndex: number;
  possible: boolean;
  /** Not possible in our model, but close enough that a clear day may touch it. */
  marginal: boolean;
  windowStart: number | null;
  windowEnd: number | null;
  minutesNeeded: number | null;
}

/**
 * Sun windows on the four representative days, using the page's default profile.
 * Ozone (from the city's position and the day) and altitude both feed the UV
 * estimate, so a high city needs fewer minutes for the same dose.
 *
 * `timezone` is the IANA name and is what makes the clock times right across a
 * DST boundary; `tz` alone is the standard-time offset. Optional only because
 * a city record may lack one, in which case the fixed offset is all there is.
 */
export function citySeasonalWindows(
  lat: number,
  lon: number,
  tz: number,
  elevationM = 0,
  timezone?: string,
): SeasonWindow[] {
  return REPRESENTATIVE_DOYS.map((doy) => {
    // `timezone` matters and was missing: without it `getCurve` places the day
    // on the fixed `tz` offset, i.e. STANDARD time all year, so every window on
    // these pages was an hour early for any city observing DST on the day in
    // question. London's September line read 10:40-13:05 (GMT) beside a hub
    // that correctly said 11:45-14:00 (BST) for the following day.
    //
    // The hub (`sunTodayData`) and the month pages (`monthData`) always passed
    // it; this call site was the only one that did not.
    const curve = getCurve(lat, lon, doy, tz, timezone);
    const exposure = computeExposureFromCurve(curve, DEFAULT_SKIN, DEFAULT_AREA, DEFAULT_TARGET_IU, null, {
      ozoneDu: ozoneColumn(lat, lon, doy),
      elevationM,
    });
    const monthIndex = dateFromDoy(doy).getUTCMonth();

    if (!exposure || exposure.windowStart < 0 || exposure.windowEnd < 0) {
      return { doy, monthIndex, possible: false, marginal: nearThreshold(lat, lon, doy, elevationM), windowStart: null, windowEnd: null, minutesNeeded: null };
    }
    return {
      doy,
      monthIndex,
      possible: true,
      marginal: false,
      windowStart: exposure.windowStart,
      windowEnd: exposure.windowEnd,
      minutesNeeded: exposure.minutesNeeded,
    };
  });
}
