/**
 * True solar time correction — the step most BaZi / Four Pillars calculators skip.
 *
 * Pipeline:
 *   1. wall-clock time + IANA time zone (historical DST rules included, via ICU) → UTC instant
 *   2. UTC + longitude × 4 min/degree → local mean solar time
 *   3. + equation of time → true (apparent) solar time
 *
 * The total correction is also decomposed into three parts (DST + longitude +
 * equation of time) whose rounded sum is always exactly equal to the total —
 * so the result can be shown as an addition table a reader can check by hand.
 *
 * Equation of time uses the NOAA approximation (error well under a minute; it
 * can only matter within ±1 minute of an hour-branch boundary). The bigger,
 * more common risk is the corrected time landing near a boundary at all —
 * see `minutesToBoundary` / `boundaryRisk`.
 *
 * No home-grown historical time-zone tables: Node's ICU data already knows
 * China's 1986–91 DST, early Taiwan/HK/Singapore DST, pre-1949 Asia/Harbin,
 * and so on. Give it the right IANA zone name and the offset is right.
 *
 * This file mirrors the engine behind https://auspiceoracle.com — the full
 * methodology, with every constant, is published at
 * https://auspiceoracle.com/en/method
 */
export interface SolarTimeParts {
    /** DST component: usually −60 when DST was in effect, else 0. Always ≤ 0. */
    dstMinutes: number;
    /** Longitude component: (birth longitude − zone's standard meridian) × 4 min/deg */
    longitudeMinutes: number;
    /** Equation-of-time component */
    equationOfTimeMinutes: number;
}
export interface TrueSolarTimeInfo {
    /** Corrected instant, as local true-solar calendar fields */
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    /** Total correction relative to the reported wall-clock time (minutes) */
    correctionMinutes: number;
    /** Equation of time, one decimal (the rounded integer lives in `parts`) */
    equationOfTimeMinutes: number;
    /** DST + longitude + equation of time; the three always sum to correctionMinutes */
    parts: SolarTimeParts;
    timeZone: string;
    /** Longitude normalized to within ±180° of the zone's standard meridian */
    longitude: number;
    /** Zone's actual UTC offset at that instant (minutes, DST included) */
    tzOffsetMinutes: number;
    /** Zone's standard offset (DST excluded) */
    standardOffsetMinutes: number;
    /** Standard meridian of the zone (degrees, east positive) = standardOffsetMinutes / 4 */
    standardMeridian: number;
    dst: {
        active: boolean;
        abbr: string;
    };
    /**
     * The reported wall-clock time never existed in that zone (spring-forward
     * gap — e.g. China, each year 1986–91, one night jumps 02:00 → 03:00).
     * When hit, the correction is computed from the jump instant, and callers
     * should tell the user to double-check which clock the record was written in.
     */
    nonexistentWallTime: {
        hit: boolean;
        gapMinutes: number;
    };
    /** Two-hour branch (子丑寅…) the corrected time falls in */
    hourBranch: string;
    /** Branch on the other side of the nearest boundary */
    neighborBranch: string;
    /** Minutes to the nearest hour-branch boundary; 0 = exactly on it */
    minutesToBoundary: number;
    /**
     * Corrected time sits close enough to a boundary that a small error in the
     * recorded birth time flips the entire hour pillar. Threshold below —
     * it is a convention, not physics; treat near-boundary charts as "cast both".
     */
    boundaryRisk: boolean;
}
/** Within this many minutes of a branch boundary we flag `boundaryRisk` */
export declare const BOUNDARY_RISK_MINUTES = 8;
/** UTC offset (minutes, east positive) of an IANA zone at a given UTC instant */
export declare function tzOffsetMinutes(timeZone: string, utcMillis: number): number;
/** Zone abbreviation, e.g. 'PDT' / 'GMT+9' */
export declare function tzAbbr(timeZone: string, utcMillis: number): string;
/**
 * Standard (non-DST) offset of the zone around a given instant.
 *
 * JS has no isdst API, so sample Jan 1, Jul 1 and the instant itself and take
 * the minimum: DST always moves the clock forward (larger offset), so the
 * minimum is the standard offset in both hemispheres. Including the instant
 * itself keeps dstMinutes ≤ 0 — otherwise Morocco-style "negative DST"
 * (Ramadan) would be reported as +60 minutes of DST.
 *
 * Limitation: in a year where the standard offset itself changed (Russia 2011,
 * parts of South America), this heuristic attributes to "standard" whichever
 * is smaller. That only affects how the parts are labeled — the total
 * correction always comes from the actual offset and is unaffected.
 */
export declare function standardOffsetMinutes(timeZone: string, utcMillis: number): number;
/**
 * Wall-clock time (in the birth zone) → UTC millis, reporting whether that
 * clock reading ever actually existed.
 *
 * At a spring-forward transition the local clock jumps straight from 01:59 to
 * 03:00 — the hour in between **never happened in that zone** (China each
 * year 1986–91; early DST in Taiwan/HK/Singapore too). For such inputs the
 * fixed-point iteration below has no solution: the computed UTC instant reads
 * back to a different local time than the input. A naive implementation
 * returns it anyway, silently landing after the jump — so 02:59 and 03:00
 * map to the same real instant yet produce different hour pillars.
 *
 * So we verify by reading back. On mismatch, classify as a gap input, pin
 * `utc` to the jump instant (the first moment the clock is continuous again)
 * and report the gap width, letting the caller say "this clock time did not
 * exist that night" instead of guessing on the user's behalf.
 */
export declare function resolveWallTime(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): {
    utc: number;
    nonexistent: boolean;
    gapMinutes: number;
};
/** Equation of time (minutes), NOAA approximation */
export declare function equationOfTimeMinutes(dayOfYear: number): number;
/**
 * Branch membership and boundary distance. Branches switch on odd hours
 * (子 starts 23:00, 丑 starts 01:00, …), 120 minutes each.
 */
export declare function hourBranchContext(hour: number, minute: number): {
    branch: string;
    neighbor: string;
    minutes: number;
};
export declare function toTrueSolarTime(year: number, month: number, day: number, hour: number, minute: number, timeZone: string, longitude: number): TrueSolarTimeInfo;
