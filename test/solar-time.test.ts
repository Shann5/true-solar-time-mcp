import { describe, expect, it } from 'vitest'
import {
  equationOfTimeMinutes,
  hourBranchContext,
  resolveWallTime,
  toTrueSolarTime,
  tzOffsetMinutes,
} from '../src/solar-time.js'

/**
 * Golden cases. Every one is published with its full derivation at
 * https://auspiceoracle.com/en/content/birth-time-test and
 * https://auspiceoracle.com/en/content/true-solar-time — these tests pin this
 * library to the same engine that produced those pages.
 */

describe('historical DST (China observed DST 1986–1991)', () => {
  it('Shanghai 1988-07-01 08:00 was really 07:02 (−58 = DST −60, longitude +6, EoT −4)', () => {
    const r = toTrueSolarTime(1988, 7, 1, 8, 0, 'Asia/Shanghai', 121.47)
    expect([r.hour, r.minute]).toEqual([7, 2])
    expect(r.correctionMinutes).toBe(-58)
    expect(r.parts).toEqual({ dstMinutes: -60, longitudeMinutes: 6, equationOfTimeMinutes: -4 })
    // the three parts must sum exactly to the total, always
    expect(r.parts.dstMinutes + r.parts.longitudeMinutes + r.parts.equationOfTimeMinutes).toBe(
      r.correctionMinutes
    )
    expect(r.dst.active).toBe(true)
  })

  it('Beijing 1988-06-15 07:30 → 06:15 (−75), the published birth-time-test case', () => {
    const r = toTrueSolarTime(1988, 6, 15, 7, 30, 'Asia/Shanghai', 116.4)
    expect([r.hour, r.minute]).toEqual([6, 15])
    expect(r.correctionMinutes).toBe(-75)
    expect(r.parts.dstMinutes).toBe(-60)
  })

  it('Vancouver 1995-07-20 12:00 → 10:41 (−78): DST −60, west of meridian −12, EoT −6', () => {
    const r = toTrueSolarTime(1995, 7, 20, 12, 0, 'America/Vancouver', -123.1)
    expect([r.hour, r.minute]).toEqual([10, 41])
    expect(r.correctionMinutes).toBe(-78)
  })
})

describe('longitude: one national clock, four geographic zones', () => {
  it('Ürümqi 1992-06-15 07:10 Beijing time is barely past 05:00 solar (−130) — two full branches', () => {
    const r = toTrueSolarTime(1992, 6, 15, 7, 10, 'Asia/Shanghai', 87.6)
    expect([r.hour, r.minute]).toEqual([4, 59])
    expect(r.correctionMinutes).toBe(-130)
    expect(r.hourBranch).toBe('寅')
    // 1 minute from the 卯 boundary — exactly the kind of chart to cast both ways
    expect(r.boundaryRisk).toBe(true)
  })

  it('Ürümqi 2001-11-03 09:00: equation of time (+16) pushes the answer back across a boundary', () => {
    const r = toTrueSolarTime(2001, 11, 3, 9, 0, 'Asia/Shanghai', 87.62)
    expect([r.hour, r.minute]).toEqual([7, 6])
    expect(r.correctionMinutes).toBe(-113)
    expect(r.parts.equationOfTimeMinutes).toBe(16)
    expect(r.minutesToBoundary).toBe(6)
    expect(r.boundaryRisk).toBe(true)
  })
})

describe('the hour that never existed (spring-forward gap)', () => {
  it('Shanghai 1988-04-17 02:30 is inside the DST gap: flagged, 60-minute gap reported', () => {
    const r = toTrueSolarTime(1988, 4, 17, 2, 30, 'Asia/Shanghai', 121.47)
    expect(r.nonexistentWallTime).toEqual({ hit: true, gapMinutes: 60 })
    // correction is computed from the jump instant, so parts still sum exactly
    expect(r.correctionMinutes).toBe(-54)
    expect(r.parts.dstMinutes + r.parts.longitudeMinutes + r.parts.equationOfTimeMinutes).toBe(-54)
  })

  it('02:59 and 03:00 that night resolve to different real instants (no silent collapse)', () => {
    const a = resolveWallTime(1988, 4, 17, 2, 59, 'Asia/Shanghai')
    const b = resolveWallTime(1988, 4, 17, 3, 0, 'Asia/Shanghai')
    expect(a.nonexistent).toBe(true)
    expect(b.nonexistent).toBe(false)
  })
})

describe('date-line normalization', () => {
  it('Chatham (176.5°W on UTC+12:45): longitude normalized, day pillar side stays right', () => {
    const r = toTrueSolarTime(1990, 1, 1, 0, 30, 'Pacific/Chatham', -176.5)
    expect([r.year, r.month, r.day]).toEqual([1989, 12, 31])
    expect(r.correctionMinutes).toBe(-95)
  })
})

describe('primitives', () => {
  it('tz offset knows historical DST: Asia/Shanghai July 1988 was UTC+9', () => {
    expect(tzOffsetMinutes('Asia/Shanghai', Date.UTC(1988, 6, 1))).toBe(540)
    expect(tzOffsetMinutes('Asia/Shanghai', Date.UTC(1988, 0, 1))).toBe(480)
  })

  it('equation of time: near zero mid-April, strongly positive early November', () => {
    expect(Math.abs(equationOfTimeMinutes(105))).toBeLessThan(1.5)
    expect(equationOfTimeMinutes(307)).toBeGreaterThan(15)
  })

  it('hour branches switch on odd hours; 23:00 belongs to 子', () => {
    expect(hourBranchContext(23, 0).branch).toBe('子')
    expect(hourBranchContext(0, 59).branch).toBe('子')
    expect(hourBranchContext(1, 0).branch).toBe('丑')
    expect(hourBranchContext(6, 59)).toEqual({ branch: '卯', neighbor: '辰', minutes: 1 })
  })
})
