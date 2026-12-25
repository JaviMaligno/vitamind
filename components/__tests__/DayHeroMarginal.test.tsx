import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: (ns: string) => (k: string, values?: Record<string, unknown>) =>
    `${ns}.${k}|${JSON.stringify(values ?? {})}`,
  useLocale: () => "es",
}));
vi.mock("@/hooks/useSolarPhase", () => ({ useSolarPhase: () => "day" }));

import DayHeroBold from "@/components/dashboard/DayHeroBold";
import type { NowStatus } from "@/lib/types";

const closed: NowStatus = {
  state: "window_closed", currentUVI: 2.8, effectiveUVI: 2.8, intensity: null,
  minutesNeeded: null, window: { start: 12 + 55 / 60, end: 13 + 40 / 60 }, bestHour: 13.25, bestMinutes: 19,
  minutesUntilWindow: null, windowClosesIn: null, cloudCover: 3,
  clearSkyWindow: { start: 12 + 55 / 60, end: 13 + 40 / 60 }, clearSkySource: "forecast", cloudDegraded: false,
  clearSkyNowUVI: 2.8, clearSkyMinutesNow: null, marginalWindow: false, windowPeakUVI: 3.02,
};
const hero = (ns: NowStatus, tomorrowHasWindow: boolean) =>
  render(<DayHeroBold nowStatus={ns} cityName="Écija" cityFlag="es" targetIU={1000} loading={false}
    lat={37.54} lon={-5.08} tomorrowHasWindow={tomorrowHasWindow} />);

describe("DayHeroBold — closed and marginal windows", () => {
  it("promises tomorrow only when the forecast backs it", () => {
    const { unmount } = hero(closed, true);
    expect(screen.getByText(/dashboard\.nowClosedHint/)).toBeTruthy();
    unmount();
    hero(closed, false);
    expect(screen.queryByText(/dashboard\.nowClosedHint/)).toBeNull();
  });

  it.each(["window_closed", "upcoming", "good_now"] as const)("says the UV is borderline when %s", (state) => {
    hero({ ...closed, state, intensity: state === "good_now" ? "moderate" : null, marginalWindow: true }, true);
    expect(screen.getByRole("heading").textContent).toContain("dashboard.nowMarginalTitle");
    const hint = screen.getByText(/dashboard\.nowMarginalHint/).textContent;
    expect(hint).toContain('"uvi":"3.0"');
    expect(hint).toContain('"start":"12:55","end":"13:40"');
    expect(screen.queryByText(/dashboard\.nowClosedHint/)).toBeNull();
  });
});
