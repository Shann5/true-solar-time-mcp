/**
 * Shared MCP server definition — used by both the stdio entry (index.ts)
 * and the hosted streamable-HTTP entry (http.ts).
 *
 * One tool, on purpose. Casting a chart is a solved, commoditized problem
 * (lunar-typescript, many MIT casters). The step nearly every tool skips is
 * converting the recorded clock time into the sun's time at the birthplace —
 * historical DST included. This server does exactly that step, and nothing else.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { toTrueSolarTime, hourBranchContext, BOUNDARY_RISK_MINUTES } from './solar-time.js'

export function buildServer(): McpServer {
  const server = new McpServer({
    name: 'true-solar-time',
    version: '1.1.0',
  })

  server.registerTool(
    'true_solar_time',
    {
      title: 'True solar time correction',
      description:
        'Convert a recorded birth time (wall clock + IANA time zone + longitude) into true solar time — ' +
        'the time a BaZi / Four Pillars chart should actually be cast from. Returns the corrected instant, ' +
        'the total correction decomposed into DST + longitude + equation-of-time (the three always sum exactly), ' +
        'the resulting two-hour branch, distance to the nearest branch boundary, and whether the reported ' +
        'clock time even existed (spring-forward DST gaps, e.g. China 1986–91). ' +
        'Deterministic: same input, same output, every time.',
      inputSchema: {
        year: z.number().int().min(1800).max(2200).describe('Birth year (Gregorian)'),
        month: z.number().int().min(1).max(12),
        day: z.number().int().min(1).max(31),
        hour: z.number().int().min(0).max(23).describe('Recorded wall-clock hour, 24h'),
        minute: z.number().int().min(0).max(59),
        timeZone: z
          .string()
          .describe("IANA time zone of the birthplace, e.g. 'Asia/Shanghai', 'America/Vancouver'"),
        longitude: z
          .number()
          .min(-180)
          .max(180)
          .describe('Birthplace longitude in degrees, east positive (Ürümqi ≈ 87.6, Vancouver ≈ -123.1)'),
      },
    },
    async ({ year, month, day, hour, minute, timeZone, longitude }) => {
      let info
      try {
        info = toTrueSolarTime(year, month, day, hour, minute, timeZone, longitude)
      } catch (e) {
        return {
          content: [
            {
              type: 'text' as const,
              text: `Error: ${e instanceof Error ? e.message : String(e)} — check that timeZone is a valid IANA name.`,
            },
          ],
          isError: true,
        }
      }

      const pad = (n: number) => String(n).padStart(2, '0')
      const summary = [
        `Corrected (true solar) time: ${info.year}-${pad(info.month)}-${pad(info.day)} ${pad(info.hour)}:${pad(info.minute)}`,
        `Total correction: ${info.correctionMinutes >= 0 ? '+' : ''}${info.correctionMinutes} min = DST ${info.parts.dstMinutes} + longitude ${info.parts.longitudeMinutes >= 0 ? '+' : ''}${info.parts.longitudeMinutes} + equation of time ${info.parts.equationOfTimeMinutes >= 0 ? '+' : ''}${info.parts.equationOfTimeMinutes}`,
        `Hour branch: ${info.hourBranch} (${info.minutesToBoundary} min from the ${info.neighborBranch} boundary)`,
        info.boundaryRisk
          ? `⚠ Boundary risk: within ${BOUNDARY_RISK_MINUTES} min of a branch boundary — a small error in the recorded time flips the hour pillar. Cast both candidates.`
          : '',
        info.nonexistentWallTime.hit
          ? `⚠ The reported clock time never existed in ${info.timeZone} (spring-forward gap of ${info.nonexistentWallTime.gapMinutes} min). The birth record was likely written in pre-jump time — verify which clock it used.`
          : '',
        info.dst.active ? `DST was in effect (${info.dst.abbr}).` : '',
      ]
        .filter(Boolean)
        .join('\n')

      return {
        content: [
          { type: 'text' as const, text: summary },
          { type: 'text' as const, text: JSON.stringify(info, null, 2) },
        ],
      }
    }
  )

  server.registerTool(
    'hour_branch',
    {
      title: 'Hour branch of a clock time',
      description:
        'Which two-hour branch (子丑寅卯…) a given time falls in, and how many minutes it sits from the ' +
        'nearest branch boundary. Use on an already-corrected time; for raw birth records use true_solar_time.',
      inputSchema: {
        hour: z.number().int().min(0).max(23),
        minute: z.number().int().min(0).max(59),
      },
    },
    async ({ hour, minute }) => {
      const hb = hourBranchContext(hour, minute)
      return {
        content: [
          {
            type: 'text' as const,
            text: `${hb.branch} — ${hb.minutes} min from the ${hb.neighbor} boundary${
              hb.minutes <= BOUNDARY_RISK_MINUTES ? ' (⚠ boundary risk: cast both candidates)' : ''
            }`,
          },
        ],
      }
    }
  )

  return server
}
