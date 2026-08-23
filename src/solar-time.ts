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
  dstMinutes: number
  /** Longitude component: (birth longitude − zone's standard meridian) × 4 min/deg */
  longitudeMinutes: number
  /** Equation-of-time component */
  equationOfTimeMinutes: number
}

export interface TrueSolarTimeInfo {
  /** Corrected instant, as local true-solar calendar fields */
  year: number
  month: number
  day: number
  hour: number
  minute: number
  /** Total correction relative to the reported wall-clock time (minutes) */
  correctionMinutes: number
  /** Equation of time, one decimal (the rounded integer lives in `parts`) */
  equationOfTimeMinutes: number
  /** DST + longitude + equation of time; the three always sum to correctionMinutes */
  parts: SolarTimeParts
  timeZone: string
  /** Longitude normalized to within ±180° of the zone's standard meridian */
  longitude: number
  /** Zone's actual UTC offset at that instant (minutes, DST included) */
  tzOffsetMinutes: number
  /** Zone's standard offset (DST excluded) */
  standardOffsetMinutes: number
  /** Standard meridian of the zone (degrees, east positive) = standardOffsetMinutes / 4 */
  standardMeridian: number
  dst: { active: boolean; abbr: string }
  /**
   * The reported wall-clock time never existed in that zone (spring-forward
   * gap — e.g. China, each year 1986–91, one night jumps 02:00 → 03:00).
   * When hit, the correction is computed from the jump instant, and callers
   * should tell the user to double-check which clock the record was written in.
   */
  nonexistentWallTime: { hit: boolean; gapMinutes: number }
  /** Two-hour branch (子丑寅…) the corrected time falls in */
  hourBranch: string
  /** Branch on the other side of the nearest boundary */
  neighborBranch: string
  /** Minutes to the nearest hour-branch boundary; 0 = exactly on it */
  minutesToBoundary: number
  /**
   * Corrected time sits close enough to a boundary that a small error in the
   * recorded birth time flips the entire hour pillar. Threshold below —
   * it is a convention, not physics; treat near-boundary charts as "cast both".
   */
  boundaryRisk: boolean
}

/** Within this many minutes of a branch boundary we flag `boundaryRisk` */
export const BOUNDARY_RISK_MINUTES = 8

/** UTC offset (minutes, east positive) of an IANA zone at a given UTC instant */
export function tzOffsetMinutes(timeZone: string, utcMillis: number): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const parts: Record<string, number> = {}
  for (const p of dtf.formatToParts(utcMillis)) {
    if (p.type !== 'literal') parts[p.type] = parseInt(p.value, 10)
  }
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
  return Math.round((asUtc - utcMillis) / 60000)
}

/** Zone abbreviation, e.g. 'PDT' / 'GMT+9' */
export function tzAbbr(timeZone: string, utcMillis: number): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' }).formatToParts(utcMillis)
  return parts.find((p) => p.type === 'timeZoneName')?.value ?? ''
}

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
export function standardOffsetMinutes(timeZone: string, utcMillis: number): number {
  const year = new Date(utcMillis).getUTCFullYear()
  return Math.min(
    tzOffsetMinutes(timeZone, Date.UTC(year, 0, 1)),
    tzOffsetMinutes(timeZone, Date.UTC(year, 6, 1)),
    tzOffsetMinutes(timeZone, utcMillis)
  )
}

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
export function resolveWallTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string
): { utc: number; nonexistent: boolean; gapMinutes: number } {
  const target = Date.UTC(year, month - 1, day, hour, minute)
  let guess = target
  for (let i = 0; i < 2; i++) {
    const offset = tzOffsetMinutes(timeZone, guess)
    guess = target - offset * 60000
  }

  // Read-back check: an existing clock time must be self-consistent
  if (tzOffsetMinutes(timeZone, guess) * 60000 + guess === target) {
    return { utc: guess, nonexistent: false, gapMinutes: 0 }
  }

  // Inside the gap. Bisect on the **UTC axis** (the local axis is
  // discontinuous here, bisecting it is meaningless) for the minute where
  // the offset jumps.
  let lo = target - 86400000
  let hi = target + 86400000
  const offBefore = tzOffsetMinutes(timeZone, lo)
  const offAfter = tzOffsetMinutes(timeZone, hi)
  while (hi - lo > 60000) {
    const mid = lo + Math.floor((hi - lo) / 2 / 60000) * 60000
    if (mid <= lo) break
    if (tzOffsetMinutes(timeZone, mid) === offBefore) lo = mid
    else hi = mid
  }
  // hi = first instant after the jump; gap width = minutes the clock skipped
  return { utc: hi, nonexistent: true, gapMinutes: offAfter - offBefore }
}

/** Equation of time (minutes), NOAA approximation */
export function equationOfTimeMinutes(dayOfYear: number): number {
  const b = (2 * Math.PI * (dayOfYear - 81)) / 364
  return 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b)
}

function utcDayOfYear(millis: number): number {
  const d = new Date(millis)
  const start = Date.UTC(d.getUTCFullYear(), 0, 1)
  return Math.floor((millis - start) / 86400000) + 1
}

/** The twelve hour-branches; index = branch ordinal (子 = 0) */
const HOUR_BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥']

/**
 * Branch membership and boundary distance. Branches switch on odd hours
 * (子 starts 23:00, 丑 starts 01:00, …), 120 minutes each.
 */
export function hourBranchContext(hour: number, minute: number): {
  branch: string
  neighbor: string
  minutes: number
} {
  const idx = Math.floor(((hour + 1) % 24) / 2)
  const pos = (((hour * 60 + minute - 60) % 120) + 120) % 120
  return pos <= 60
    ? { branch: HOUR_BRANCHES[idx], neighbor: HOUR_BRANCHES[(idx + 11) % 12], minutes: pos }
    : { branch: HOUR_BRANCHES[idx], neighbor: HOUR_BRANCHES[(idx + 1) % 12], minutes: 120 - pos }
}

/**
 * Normalize longitude to within ±180° of the zone's standard meridian.
 * Regions across the date line from their meridian (Chatham at 176.5°W on
 * UTC+12:45, Samoa, Kiritimati) would otherwise get a mean solar time a full
 * day off — which mis-casts the day pillar.
 */
function normalizeLongitude(longitude: number, standardMeridian: number): number {
  let lon = longitude
  while (lon - standardMeridian > 180) lon -= 360
  while (lon - standardMeridian < -180) lon += 360
  return lon
}

/**
 * The three rounded parts must sum exactly to the rounded total, or the
 * addition table stops adding up. Distribute the residual (at most ±1) to the
 * component with the largest rounding error — the zone offset is always whole
 * minutes, so it lands on longitude or the equation of time.
 */
function allocateParts(total: number, exact: [number, number, number]): [number, number, number] {
  const rounded = exact.map((v) => Math.round(v)) as [number, number, number]
  let residual = total - rounded[0] - rounded[1] - rounded[2]
  const order = exact
    .map((v, i) => ({ i, err: Math.abs(v - rounded[i]) }))
    .sort((a, b) => b.err - a.err)
  for (const { i } of order) {
    if (residual === 0) break
    const step = Math.sign(residual)
    rounded[i] += step
    residual -= step
  }
  return rounded
}

export function toTrueSolarTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
  longitude: number
): TrueSolarTimeInfo {
  const resolved = resolveWallTime(year, month, day, hour, minute, timeZone)
  const utc = resolved.utc
  const actualOffset = tzOffsetMinutes(timeZone, utc)
  const stdOffset = standardOffsetMinutes(timeZone, utc)
  const standardMeridian = stdOffset / 4
  const lon = normalizeLongitude(longitude, standardMeridian)

  // local mean solar time = UTC + longitude × 4 min (east positive)
  const meanSolar = utc + lon * 4 * 60000
  const eot = equationOfTimeMinutes(utcDayOfYear(meanSolar))
  const trueSolar = meanSolar + eot * 60000

  const d = new Date(trueSolar)
  // The correction's reference is the clock time the user reported. A gap
  // input has no such clock time, so use the local reading at the jump
  // instant instead — otherwise the three parts stop summing to the total.
  const clockAsUtc = resolved.nonexistent
    ? utc + actualOffset * 60000
    : Date.UTC(year, month - 1, day, hour, minute)
  const correctionMinutes = Math.round((trueSolar - clockAsUtc) / 60000)

  // total = −actual offset + longitude×4 + EoT
  //       = (standard − actual) + (longitude×4 − standard) + EoT
  //       =        DST         +      longitude           + EoT
  const [dstMinutes, longitudeMinutes, eotMinutes] = allocateParts(correctionMinutes, [
    stdOffset - actualOffset,
    lon * 4 - stdOffset,
    eot,
  ])

  const outHour = d.getUTCHours()
  const outMinute = d.getUTCMinutes()
  const hb = hourBranchContext(outHour, outMinute)

  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: outHour,
    minute: outMinute,
    correctionMinutes,
    equationOfTimeMinutes: Math.round(eot * 10) / 10,
    parts: { dstMinutes, longitudeMinutes, equationOfTimeMinutes: eotMinutes },
    timeZone,
    longitude: lon,
    tzOffsetMinutes: actualOffset,
    standardOffsetMinutes: stdOffset,
    standardMeridian,
    dst: { active: dstMinutes !== 0, abbr: tzAbbr(timeZone, utc) },
    nonexistentWallTime: {
      hit: resolved.nonexistent,
      gapMinutes: resolved.nonexistent ? resolved.gapMinutes : 0,
    },
    hourBranch: hb.branch,
    neighborBranch: hb.neighbor,
    minutesToBoundary: hb.minutes,
    boundaryRisk: hb.minutes <= BOUNDARY_RISK_MINUTES,
  }
}
