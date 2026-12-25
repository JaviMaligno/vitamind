import { describe, expect, it } from "vitest";
import { readDayMeta, statusKey, formatCountdown, fmtMin, DAY_CURVE_META_KEY, type DayMeta } from "../data";
import { renderDay, verdict, stats } from "../render";
import { fmtHour } from "../data";
import { fmtTime as appFmtTime } from "@/lib/solar";
import { DAY_COPY } from "../generated-copy";
import { resolveWidgetLocale, emptyText, WIDGET_LOCALES } from "../i18n";
import { getStatusKey, formatCountdown as appCountdown, fmtMin as appFmtMin } from "@/components/dashboard/day-status";

/**
 * This widget answers "should I go outside now?", and #29 established that the
 * answer is a verdict plus a few numbers — the same thing the app's own hero
 * shows — not an elevation curve the reader has to decode first.
 */

const base: DayMeta = {
  state: "good_now", intensity: "optimal", phase: "day", uvIndex: 7.4, minutesNeeded: 12,
  windowStart: 11, windowEnd: 17, minutesUntilWindow: null, windowClosesInMinutes: 95,
  bestHour: 14, bestMinutes: 10, cloudCoverPercent: 15, cloudDegraded: false,
};
const meta = (over: Partial<DayMeta> = {}): DayMeta => ({ ...base, ...over });
const wrap = (payload: unknown) => ({ content: [], _meta: { [DAY_CURVE_META_KEY]: payload } });

describe("agreement with the app", () => {
  it("derives the same verdict key as the dashboard does", () => {
    // Both sides must classify a moment identically, or the chat and the app
    // describe the same instant differently.
    const cases = [
      { state: "good_now", intensity: "optimal" },
      { state: "good_now", intensity: "moderate" },
      { state: "upcoming", intensity: null },
      { state: "window_closed", intensity: null },
      { state: "no_synthesis", intensity: null },
    ] as const;
    for (const c of cases) {
      expect(statusKey(c), JSON.stringify(c))
        .toBe(getStatusKey({ ...c, currentUVI: 0, effectiveUVI: 0, minutesNeeded: null, window: null,
          bestHour: null, bestMinutes: null, minutesUntilWindow: null, windowClosesIn: null,
          cloudCover: null, clearSkyWindow: null, clearSkySource: "model" as const, cloudDegraded: false,
          clearSkyNowUVI: 0, clearSkyMinutesNow: null,
          marginalWindow: false, windowPeakUVI: null }));
    }
  });

  it("formats durations exactly as the app does", () => {
    for (const m of [0.4, 1, 45, 59, 60, 61, 125, 600]) {
      expect(formatCountdown(m), `countdown ${m}`).toBe(appCountdown(m));
      expect(fmtMin(m), `fmtMin ${m}`).toBe(appFmtMin(m));
    }
  });

  it("uses the app's own sentences, not new ones", () => {
    // The copy is lifted from messages/*.json at build time; a widget that
    // paraphrased would drift the moment anyone edited the app.
    expect(verdict(meta(), "es").headline).toBe(DAY_COPY.es.nowOptimalTitle);
    expect(verdict(meta({ intensity: "moderate" }), "es").headline).toBe(DAY_COPY.es.nowModerateTitle);
  });
});

describe("verdict", () => {
  it("distinguishes optimal from merely usable", () => {
    const a = verdict(meta({ intensity: "optimal" }), "en").headline;
    const b = verdict(meta({ intensity: "moderate" }), "en").headline;
    expect(a).not.toBe(b);
  });

  it("fills the countdown and hour into the upcoming headline", () => {
    const v = verdict(meta({ state: "upcoming", intensity: null, minutesUntilWindow: 95, windowStart: 11 }), "en");
    expect(v.headline).toContain("1h 35min");
    expect(v.headline).toContain("11:00");
    expect(v.headline).not.toContain("{");
  });

  it("names the hour the window closed", () => {
    const v = verdict(meta({ state: "window_closed", intensity: null, windowEnd: 17 }), "en");
    expect(v.headline).toContain("17:00");
    expect(v.hint).toBe(DAY_COPY.en.nowClosedHint);
  });

  it("blames the clouds when the clouds are to blame", () => {
    expect(verdict(meta({ state: "no_synthesis", intensity: null, cloudDegraded: true }), "en").hint)
      .toBe(DAY_COPY.en.cloudDegradedFull);
    expect(verdict(meta({ state: "no_synthesis", intensity: null, cloudDegraded: false }), "en").hint)
      .toBe(DAY_COPY.en.noWindowHint);
  });
});

describe("stats", () => {
  it("shows UV, window, time needed and the countdown while the sun is usable", () => {
    const labels = stats(meta(), "en").map((s) => s.label);
    expect(labels).toEqual([
      DAY_COPY.en.currentUVI, DAY_COPY.en.nowWindow, DAY_COPY.en.nowTimeNeeded, DAY_COPY.en.nowClosesIn,
    ]);
  });

  it("swaps the countdown for the best hour when the window has not opened", () => {
    const labels = stats(meta({ state: "upcoming", intensity: null, minutesUntilWindow: 60 }), "en").map((s) => s.label);
    expect(labels).toContain(DAY_COPY.en.nowBestHour);
    expect(labels).not.toContain(DAY_COPY.en.nowClosesIn);
  });

  it("shows nothing on a day with no window at all", () => {
    // A UV reading and an empty window would be noise around a verdict that has
    // already said everything.
    expect(stats(meta({ state: "no_synthesis", intensity: null }), "en")).toEqual([]);
  });

  it("drops a stat whose value is missing rather than printing a blank", () => {
    const labels = stats(meta({ minutesNeeded: null, windowClosesInMinutes: null }), "en").map((s) => s.label);
    expect(labels).toEqual([DAY_COPY.en.currentUVI, DAY_COPY.en.nowWindow]);
  });
});

describe("renderDay", () => {
  it("puts the answer in words first, and draws no chart", () => {
    const html = renderDay({ meta: meta(), locale: "es" });
    expect(html).toContain(DAY_COPY.es.nowOptimalTitle);
    expect(html).not.toContain("<svg");
    expect(html).not.toContain("<path");
  });

  it("colours the status dot per verdict, matching the app's palette", () => {
    expect(renderDay({ meta: meta({ intensity: "optimal" }), locale: "en" })).toContain("#5fd39b");
    expect(renderDay({ meta: meta({ intensity: "moderate" }), locale: "en" })).toContain("#fbbf24");
    expect(renderDay({ meta: meta({ state: "no_synthesis", intensity: null }), locale: "en" })).toContain("#f87171");
  });

  it("says so when nothing arrived", () => {
    expect(renderDay({ meta: null, locale: "es", emptyText: emptyText("es") })).toContain("No se recibió");
  });

  it("escapes copy instead of trusting it", () => {
    expect(renderDay({ meta: meta(), locale: "en" })).not.toContain("<script");
  });
});

describe("readDayMeta", () => {
  it("keeps intensity, which is what separates 'perfect' from 'usable'", () => {
    expect(readDayMeta(wrap(base))?.intensity).toBe("optimal");
    expect(readDayMeta(wrap({ ...base, intensity: "moderate" }))?.intensity).toBe("moderate");
    expect(readDayMeta(wrap({ ...base, intensity: "excellent" }))?.intensity).toBeNull();
  });

  it("refuses a payload with no UV reading", () => {
    expect(readDayMeta(wrap({ ...base, uvIndex: "high" }))).toBeNull();
    expect(readDayMeta(null)).toBeNull();
  });

  it("keeps nulls as nulls instead of inventing zeros", () => {
    const m = readDayMeta(wrap({ ...base, minutesNeeded: null, bestHour: null }));
    expect(m?.minutesNeeded).toBeNull();
    expect(m?.bestHour).toBeNull();
  });
});

describe("copy coverage", () => {
  it("has every verdict in all six languages", () => {
    for (const locale of WIDGET_LOCALES) {
      for (const key of ["nowOptimalTitle", "nowModerateTitle", "nowUpcomingTitle", "nowClosedTitle", "noWindowToday"] as const) {
        expect(DAY_COPY[locale][key].length, `${locale}/${key}`).toBeGreaterThan(0);
      }
      expect(emptyText(locale).length, locale).toBeGreaterThan(0);
    }
  });

  it("maps host locales onto what we speak", () => {
    expect(resolveWidgetLocale("es-419")).toBe("es");
    expect(resolveWidgetLocale("pt-BR")).toBe("en");
  });
});

/**
 * The poster carried a flat navy plate, so a widget shown at midday looked like
 * midnight and stopped matching the app, whose hero paints the sky for the hour
 * (`useSolarPhase` → `PHASE_STYLE`). The phase is content, not theme: it says
 * what time it is there. The host still owns light/dark.
 */
describe("the sky follows the hour", () => {
  const base = {
    state: "good_now", intensity: "moderate", uvIndex: 4.9, minutesNeeded: 11,
    windowStart: 11, windowEnd: 19, minutesUntilWindow: null, windowClosesInMinutes: 72,
    bestHour: 15, bestMinutes: 9, cloudCoverPercent: 20, cloudDegraded: false,
  };

  const withPhase = (phase: string | null) =>
    readDayMeta({ content: [], _meta: { [DAY_CURVE_META_KEY]: { ...base, phase } } });

  it("paints a different sky for each phase", () => {
    const skies = ["dawn", "day", "dusk", "night"].map(
      (phase) => renderDay({ meta: withPhase(phase), locale: "es" }),
    );
    // Four phases, four backgrounds — the bug was that all four were identical.
    expect(new Set(skies).size).toBe(4);
  });

  it("uses the app's own gradients, not invented ones", () => {
    // Same literals as --grad-day / --grad-dusk in app/globals.css; if that file
    // moves, this is where the divergence surfaces.
    expect(renderDay({ meta: withPhase("day"), locale: "es" })).toContain("#6fb7ef");
    expect(renderDay({ meta: withPhase("dusk"), locale: "es" })).toContain("#7a3a9e");
  });

  it("keeps the poster dark enough for white text in every phase", () => {
    // The app veils the gradient with a scrim so the headline survives a pale
    // midday sky. Without it, white on #a6d4f4 is unreadable.
    for (const phase of ["dawn", "day", "dusk", "night"]) {
      expect(renderDay({ meta: withPhase(phase), locale: "es" }), phase).toContain("rgba(10,15,40");
    }
  });

  it("falls back to night when the server sends no phase", () => {
    expect(renderDay({ meta: withPhase(null), locale: "es" })).toContain("#0a0e24");
  });

  it("ignores a phase the server should never send", () => {
    expect(renderDay({ meta: withPhase("teatime"), locale: "es" })).toContain("#0a0e24");
  });
});

describe("fractional hours never reach the screen as decimals", () => {
  /**
   * `11.833333333333334:00 – 13.916666666666666:00` shipped to the dashboard's
   * stat row for exactly one build. Window bounds and the peak became fractional
   * hours when the solar curve stopped being sampled once an hour, and three
   * call sites were still pasting `:00` onto the raw number. Two were headlines
   * and got caught; this one was a stat and did not, because nothing rendered it
   * in a test.
   *
   * The assertion is deliberately dumb — no digit-dot-digit anywhere in the
   * output — so it catches the next one wherever it appears.
   */
  const fractional = {
    state: "good_now" as const, intensity: "optimal" as const, uvIndex: 3.4,
    minutesNeeded: 17, windowStart: 11.833333333333334, windowEnd: 13.916666666666666,
    minutesUntilWindow: null, windowClosesInMinutes: 72,
    bestHour: 12.833333333333334, bestMinutes: 17, cloudCoverPercent: 20, cloudDegraded: false,
    phase: "day" as const,
  };

  it("formats the window and the best hour as clock times", () => {
    const rows = stats(fractional, "es");
    const window = rows.find((r) => r.label === DAY_COPY.es.nowWindow)!;
    expect(window.value).toBe("11:50 – 13:55");
    // Every row that carries a clock time. The UV reading is excluded because
    // "3.4" is the number it is supposed to print.
    const clockRows = rows.filter((r) => r.label !== DAY_COPY.es.currentUVI);
    for (const row of clockRows) {
      expect(row.value, row.label).not.toMatch(/\d\.\d/);
    }
  });

  it("formats them in the headline too", () => {
    for (const state of ["upcoming", "window_closed"] as const) {
      const v = verdict({ ...fractional, state, intensity: null, minutesUntilWindow: 30 }, "es");
      expect(v.headline, state).not.toMatch(/\d\.\d/);
    }
  });

  it("agrees with the app's own formatter", () => {
    // Same parity rule the countdown helpers here already follow.
    for (const h of [0, 9.5, 11.833333333333334, 13.916666666666666, 23.99]) {
      expect(fmtHour(h), `h=${h}`).toBe(appFmtTime(h));
    }
  });
});
