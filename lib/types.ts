export type CitySource = "builtin" | "geonames" | "nominatim" | "custom";

export interface City {
  id: string;
  name: string;
  lat: number;
  lon: number;
  tz: number;
  timezone?: string;  // IANA timezone (e.g. "Europe/Madrid")
  /**
   * Ground elevation in metres above sea level. Clear-sky UV rises ~8% per km,
   * so this feeds the UV model. May be negative (Amsterdam is -2 m).
   * Absent for user-added / geocoded cities, which are treated as sea level.
   */
  elevation?: number;
  country?: string;
  flag?: string;
  population?: number;
  /**
   * The canonical URL slug of this city's on-demand page (`toledo-es`). Present
   * only for rows that come from the `cities` table, which is where the slug is
   * assigned once and never recomputed. Curated cities do not use it — their
   * slug is localized and lives in lib/city-slugs.ts.
   */
  slug?: string;
  source: CitySource;
}

export interface SolarPoint {
  localHours: number;
  elevation: number;
}

export interface VitDWindow {
  start: number;
  end: number;
  peak: number;
}

export interface HoverInfo {
  lat: number;
  lon: number;
  name: string;
  snap: City | null;
}

export interface WeatherHour {
  time: string;
  /** Open-Meteo's `uv_index`: what reaches the ground, clouds included. */
  uvIndex: number;
  /**
   * Open-Meteo's `uv_index_clear_sky` for the same hour: the same model with
   * the clouds taken out.
   *
   * It is the reference `uvIndex` should be judged against, and the reason is
   * that the alternative is judging it against OURS. `lib/uv-model.ts` runs on
   * van Heuklon (1979) ozone, which has no day-to-day term and a documented low
   * equatorial baseline, so the two models disagree by up to a factor of two
   * (docs/uv-sources.md). Dividing their number by ours measured that
   * disagreement as if it were cloud.
   *
   * Null when the upstream did not return it — the archive host does not carry
   * UV at all, and the field is young enough not to be assumed.
   */
  uvIndexClearSky: number | null;
  cloudCover: number;
  /**
   * Set when `uvIndex` was rebuilt from the five-model irradiance median
   * (lib/cloud-transmission.ts): the fraction of the clear sky getting through,
   * so `uvIndex === uvIndexClearSky * cloudTransmission`. Absent when the hour
   * is Open-Meteo's own reading.
   */
  cloudTransmission?: number;
}

export interface WeatherData {
  hours: WeatherHour[];
  fetchedAt: number;
}

export interface Preferences {
  threshold: number;
  lastCityId?: string;
  skinType?: 1 | 2 | 3 | 4 | 5 | 6;
  areaFraction?: number;
  age?: number;
  targetIU?: number;
}

export interface UserProfile {
  id: string;
  email: string;
  skinType: 1 | 2 | 3 | 4 | 5 | 6;
  areaFraction: number;
  age: number | null;
  targetIU: number;
  favorites: string[];
  customLocations: City[];
  lastCityId: string | null;
  history: DayRecord[];
}

export interface NowStatus {
  state: "good_now" | "upcoming" | "window_closed" | "no_synthesis";
  currentUVI: number;
  effectiveUVI: number;
  intensity: "optimal" | "moderate" | null;
  minutesNeeded: number | null;
  window: { start: number; end: number } | null;
  bestHour: number | null;
  bestMinutes: number | null;
  minutesUntilWindow: number | null;
  windowClosesIn: number | null;
  cloudCover: number | null;
  /**
   * The window the SUN alone allows today: hours whose clear-sky UVI reaches
   * MIN_UVI, computed from the solar curve and this place's ozone column. It
   * ignores the sky entirely, so it is the same claim the city and hub pages
   * publish — which is exactly why it belongs here. Null on a day the sun never
   * gets high enough at all.
   */
  clearSkyWindow: { start: number; end: number } | null;
  /**
   * Where `clearSkyWindow` got its absolute values: `"forecast"` when
   * Open-Meteo supplied `uv_index_clear_sky` for this day, `"model"` when it
   * did not and `lib/uv-model.ts` answered alone. Worth surfacing because the
   * two disagree by up to a factor of two (docs/uv-sources.md), so a reader —
   * or a reviewer — should be able to tell which one is talking.
   */
  clearSkySource: "forecast" | "model";
  /**
   * True when the sun WOULD allow synthesis today (`clearSkyWindow` is set) but
   * the forecast's cloud-attenuated UV never reaches the threshold, so `window`
   * is null. The difference between "the sun is too low today" and "it is too
   * cloudy today" — two sentences a reader can tell apart by looking out of a
   * window, and which the app must not confuse.
   */
  cloudDegraded: boolean;
  /**
   * The UV index at THIS minute with no cloud in the way: the solar curve,
   * calibrated onto the forecast's own `uv_index_clear_sky` where it has one.
   *
   * `effectiveUVI` is a grid-cell average — it blends the patches of sky that
   * are cloudy with the ones that are not. Under broken cloud the reader may be
   * standing in sunlight the cell average does not describe, and the direct beam
   * on their skin is close to the clear-sky value. This is that value, so the
   * app can answer "and if the sun is on me right now?" instead of only "what
   * does the average cell see?". 0 at night or with no curve.
   */
  clearSkyNowUVI: number;
  /** Minutes for the target dose at `clearSkyNowUVI`; null when it is below MIN_UVI. */
  clearSkyMinutesNow: number | null;
  /**
   * True when the forecast gives a window today but our own clear-sky model,
   * which the city pages publish, never reaches MIN_UVI. The two models disagree
   * and neither is known to be right (docs/ozone-rebase.md), so the app must not
   * turn it into a flat yes while the city page says no.
   */
  marginalWindow: boolean;
  /** Peak UVI inside `window`, on the same scale that decided it; null without one. */
  windowPeakUVI: number | null;
}

export interface DayRecord {
  date: string;            // "2026-03-14" ISO date
  cityId: string;          // user's city that day
  peakUVI: number;         // actual peak UVI from Open-Meteo
  windowStart: number;     // hour (e.g., 12.5 = 12:30)
  windowEnd: number;       // hour
  minutesNeeded: number;   // based on user profile
  sufficient: boolean;     // conditions met for synthesis?
  userOverride: boolean | null; // null = not edited, true/false = user corrected
}
