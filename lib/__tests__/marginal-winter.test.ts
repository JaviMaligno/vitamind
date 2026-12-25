import { describe, it, expect } from "vitest";
import { computeExposure, estimateUVFromElevation, forecastWindow, getCurrentStatus } from "@/lib/vitd";
import { getCurve } from "@/lib/solar";
import { ozoneColumn } from "@/lib/uv-model";
import { citySeasonalWindows, cityYearProfile } from "@/lib/city-content";
import { hasWindowTomorrow } from "@/components/dashboard/day-status";
import { parseForecast } from "@/hooks/useForecast";
import { BUILTIN_CITIES } from "@/lib/cities";
import type { WeatherHour } from "@/lib/types";

/**
 * Near Ecija on 2026-12-25 the dashboard announced a window that had closed at
 * 13:40 while Seville's page said December was not possible, and the forecast
 * row put the same window at 14:00-15:00.
 */
const ECIJA = { lat: 37.54, lon: -5.08, tz: 1, timezone: "Europe/Madrid" };
const DOY = 359;
const curve = getCurve(ECIJA.lat, ECIJA.lon, DOY, ECIJA.tz, ECIJA.timezone);
const ctx = { ozoneDu: ozoneColumn(ECIJA.lat, ECIJA.lon, DOY) };

/** Open-Meteo-shaped hours (each stamp describes the hour before it), `scale` times our model. */
function hoursFor(date: string, scale: number): WeatherHour[] {
  return Array.from({ length: 24 }, (_, h) => {
    const pts = curve.filter((p) => p.localHours >= h - 1 && p.localHours < h);
    const uvi = pts.length
      ? (scale * pts.reduce((s, p) => s + estimateUVFromElevation(p.elevation, ctx), 0)) / pts.length
      : 0;
    return { time: `${date}T${String(h).padStart(2, "0")}:00`, uvIndex: uvi, uvIndexClearSky: uvi, cloudCover: 3 };
  });
}

const statusAt = (iso: string, hours: WeatherHour[] | null) =>
  getCurrentStatus(hours && { hours }, curve, 3, 0.25, 1000, null, new Date(iso), ECIJA.timezone, ctx);

describe("marginal window", () => {
  it("flags a window the forecast gives and our model does not", () => {
    const s = statusAt("2026-12-25T15:00:00Z", hoursFor("2026-12-25", 1.42));
    expect(s.state).toBe("window_closed");
    expect(s.marginalWindow).toBe(true);
    expect(s.windowPeakUVI).toBeGreaterThanOrEqual(3);
  });

  it("is not raised without a window", () => {
    expect(statusAt("2026-12-25T15:00:00Z", hoursFor("2026-12-25", 1)).marginalWindow).toBe(false);
    expect(statusAt("2026-12-25T15:00:00Z", null).marginalWindow).toBe(false);
  });

  it("is not raised when both models give a window", () => {
    const june = getCurve(ECIJA.lat, ECIJA.lon, 172, ECIJA.tz, ECIJA.timezone);
    const s = getCurrentStatus(null, june, 3, 0.25, 1000, null, new Date("2026-06-21T12:00:00Z"), ECIJA.timezone, ctx);
    expect(s.window).not.toBeNull();
    expect(s.marginalWindow).toBe(false);
  });
});

describe("forecast hours end at their stamp", () => {
  it("reads a 14:00 reading as 13:00-14:00", () => {
    expect(forecastWindow([{ hour: 13, uvi: 2.9 }, { hour: 14, uvi: 3 }, { hour: 15, uvi: 2.8 }]))
      .toEqual({ start: 13, end: 14, bestHour: 13.5, peakUVI: 3 });
    expect(forecastWindow([{ hour: 14, uvi: 2.9 }])).toBeNull();
  });

  it("gives the detail panel and the row the same window, overlapping the live one", () => {
    const hours = hoursFor("2026-12-25", 1.42);
    const exposure = computeExposure(hours, 3, 0.25)!;
    const [day] = parseForecast({ hours });
    const live = statusAt("2026-12-25T15:00:00Z", hours).window!;
    expect([day.windowStart, day.windowEnd]).toEqual([exposure.windowStart, exposure.windowEnd]);
    expect(exposure.windowStart).toBeLessThan(live.end);
    expect(exposure.windowEnd).toBeGreaterThan(live.start);
    const best = exposure.hourlyMinutes.reduce((a, b) => (b.uvi > a.uvi ? b : a));
    expect(best.hour).toBe(Math.floor(exposure.bestHour));
  });
});

describe("the reading for this minute agrees with the window", () => {
  // The hourly reading stamped 14:00 stays above 3 while the window has closed.
  it.each([["clear", 1.42], ["stronger", 1.8], ["none", 1]])("%s day, minute by minute", (_name, scale) => {
    const hours = hoursFor("2026-12-25", scale);
    for (let m = 8 * 60; m < 17 * 60; m += 5) {
      const iso = new Date(Date.UTC(2026, 11, 25, 0, m)).toISOString();
      const s = statusAt(iso, hours);
      const local = m / 60 + 1;
      const inside = s.window !== null && local >= s.window.start - 1e-6 && local <= s.window.end + 1e-6;
      expect(s.state === "good_now", iso).toBe(inside);
      expect(s.effectiveUVI >= 3, iso).toBe(inside);
      if (s.state === "upcoming") expect(s.minutesUntilWindow).toBeCloseTo((s.window!.start - local) * 60, 3);
    }
  });

  it("reads each hour at its centre when there is no curve", () => {
    const hours = hoursFor("2026-12-25", 1.42);
    const at = (iso: string) => getCurrentStatus({ hours }, [], 3, 0.25, 1000, null, new Date(iso), ECIJA.timezone, ctx);
    const { start, end } = forecastWindow(hours.map((h, i) => ({ hour: i, uvi: h.uvIndex })))!;
    expect(at("2026-12-25T12:30:00Z")).toMatchObject({ state: "good_now", window: { start, end } });
    expect(at("2026-12-25T15:00:00Z").state).toBe("window_closed");
  });
});

describe("hasWindowTomorrow", () => {
  const forecast = parseForecast({
    hours: [...hoursFor("2026-12-25", 1.42), ...hoursFor("2026-12-26", 1.42), ...hoursFor("2026-12-27", 1)],
  });

  it("follows the forecast for the location's own tomorrow", () => {
    expect(hasWindowTomorrow(forecast, "Europe/Madrid", new Date("2026-12-25T15:00:00Z"))).toBe(true);
    expect(hasWindowTomorrow(forecast, "Europe/Madrid", new Date("2026-12-26T15:00:00Z"))).toBe(false);
    // Still the 25th in UTC, already the 26th in Madrid.
    expect(hasWindowTomorrow(forecast, "Europe/Madrid", new Date("2026-12-25T23:30:00Z"))).toBe(false);
  });

  it("promises nothing without a forecast for that day", () => {
    expect(hasWindowTomorrow(null, "Europe/Madrid", new Date())).toBe(false);
    expect(hasWindowTomorrow(forecast, "Europe/Madrid", new Date("2027-01-02T12:00:00Z"))).toBe(false);
  });
});

describe("city page wording", () => {
  const city = (id: string) => BUILTIN_CITIES.find((c) => c.id === `builtin:${id}`)!;
  it.each([["sevilla", true], ["atenas", true], ["madrid", false], ["roma", false], ["londres", false]])(
    "%s: near the threshold all winter = %s",
    (id, expected) => {
      const c = city(id);
      expect(cityYearProfile(c.lat, c.lon, c.elevation ?? 0).impossibleIsMarginal).toBe(expected);
      const december = citySeasonalWindows(c.lat, c.lon, c.tz, c.elevation ?? 0, c.timezone)[3];
      expect(december).toMatchObject({ possible: false, marginal: expected });
    },
  );
});
