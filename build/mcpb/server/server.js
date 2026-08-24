/**
 * Shared MCP server definition — used by both the stdio entry (index.ts)
 * and the hosted streamable-HTTP entry (http.ts).
 *
 * One tool, on purpose. Casting a chart is a solved, commoditized problem
 * (lunar-typescript, many MIT casters). The step nearly every tool skips is
 * converting the recorded clock time into the sun's time at the birthplace —
 * historical DST included. This server does exactly that step, and nothing else.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { toTrueSolarTime, hourBranchContext, BOUNDARY_RISK_MINUTES } from './solar-time.js';
/** All tools are pure lookups/computation: read-only, idempotent, closed-world */
const PURE_TOOL = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
};
const TST_OUTPUT = {
    correctedTime: z
        .object({ year: z.number(), month: z.number(), day: z.number(), hour: z.number(), minute: z.number() })
        .describe('True solar time at the birthplace — cast the chart from this'),
    correctionMinutes: z.number().describe('Total correction relative to the reported wall-clock time'),
    parts: z
        .object({
        dstMinutes: z.number().describe('Daylight-saving component (≤ 0)'),
        longitudeMinutes: z.number().describe('Longitude-vs-standard-meridian component'),
        equationOfTimeMinutes: z.number().describe('Equation-of-time component'),
    })
        .describe('The three components always sum exactly to correctionMinutes'),
    hourBranch: z.string().describe('Two-hour branch (子丑寅…) the corrected time falls in'),
    neighborBranch: z.string().describe('Branch on the other side of the nearest boundary'),
    minutesToBoundary: z.number().describe('Minutes to the nearest hour-branch boundary; 0 = exactly on it'),
    boundaryRisk: z.boolean().describe(`Within ${BOUNDARY_RISK_MINUTES} min of a boundary — cast both candidate hours`),
    nonexistentWallTime: z.object({
        hit: z.boolean().describe('True if the reported clock time never existed (spring-forward DST gap)'),
        gapMinutes: z.number().describe('Width of the gap in minutes; 0 when hit is false'),
    }),
    dst: z.object({ active: z.boolean(), abbr: z.string().describe("Zone abbreviation, e.g. 'PDT'") }),
    timeZone: z.string().describe('IANA zone the correction was computed against'),
    longitude: z.number().describe('Longitude normalized to within ±180° of the zone standard meridian'),
};
/**
 * @param identity overrides for the desktop-extension build, which ships extra
 * (remote) tools and therefore introduces itself under its own name.
 */
export function buildServer(identity) {
    const server = new McpServer({
        name: identity?.name ?? 'true-solar-time',
        version: identity?.version ?? '1.1.0',
        title: identity?.title ?? 'True Solar Time',
        websiteUrl: identity?.websiteUrl ?? 'https://auspiceoracle.com/en/content/true-solar-time',
        icons: [{ src: 'https://auspiceoracle.com/apple-icon.png', mimeType: 'image/png', sizes: ['180x180'] }],
    });
    server.registerTool('true_solar_time', {
        title: 'True solar time correction',
        description: 'Convert a recorded birth time (wall clock + IANA time zone + longitude) into true solar time — ' +
            'the time a BaZi / Four Pillars chart should actually be cast from. Returns the corrected instant, ' +
            'the total correction decomposed into DST + longitude + equation-of-time (the three always sum exactly), ' +
            'the resulting two-hour branch, distance to the nearest branch boundary, and whether the reported ' +
            'clock time even existed (spring-forward DST gaps, e.g. China 1986–91). ' +
            'Deterministic: same input, same output, every time.',
        inputSchema: {
            year: z.number().int().min(1800).max(2200).describe('Birth year, Gregorian calendar'),
            month: z.number().int().min(1).max(12).describe('Birth month, 1–12'),
            day: z.number().int().min(1).max(31).describe('Birth day of month, 1–31'),
            hour: z.number().int().min(0).max(23).describe('Recorded wall-clock hour, 24-hour format'),
            minute: z.number().int().min(0).max(59).describe('Recorded wall-clock minute, 0–59'),
            timeZone: z
                .string()
                .describe("IANA time zone of the birthplace, e.g. 'Asia/Shanghai', 'America/Vancouver'"),
            longitude: z
                .number()
                .min(-180)
                .max(180)
                .describe('Birthplace longitude in degrees, east positive (Ürümqi ≈ 87.6, Vancouver ≈ -123.1)'),
        },
        outputSchema: TST_OUTPUT,
        annotations: { ...PURE_TOOL, title: 'True solar time correction' },
    }, async ({ year, month, day, hour, minute, timeZone, longitude }) => {
        let info;
        try {
            info = toTrueSolarTime(year, month, day, hour, minute, timeZone, longitude);
        }
        catch (e) {
            return {
                content: [
                    {
                        type: 'text',
                        text: `Error: ${e instanceof Error ? e.message : String(e)} — check that timeZone is a valid IANA name.`,
                    },
                ],
                isError: true,
            };
        }
        const pad = (n) => String(n).padStart(2, '0');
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
            .join('\n');
        return {
            content: [{ type: 'text', text: summary }],
            structuredContent: {
                correctedTime: { year: info.year, month: info.month, day: info.day, hour: info.hour, minute: info.minute },
                correctionMinutes: info.correctionMinutes,
                parts: info.parts,
                hourBranch: info.hourBranch,
                neighborBranch: info.neighborBranch,
                minutesToBoundary: info.minutesToBoundary,
                boundaryRisk: info.boundaryRisk,
                nonexistentWallTime: info.nonexistentWallTime,
                dst: info.dst,
                timeZone: info.timeZone,
                longitude: info.longitude,
            },
        };
    });
    server.registerTool('hour_branch', {
        title: 'Hour branch of a clock time',
        description: 'Which two-hour branch (子丑寅卯…) a given time falls in, and how many minutes it sits from the ' +
            'nearest branch boundary. Use on an already-corrected time; for raw birth records use true_solar_time.',
        inputSchema: {
            hour: z.number().int().min(0).max(23).describe('Hour of day, 24-hour format (already solar-corrected)'),
            minute: z.number().int().min(0).max(59).describe('Minute, 0–59'),
        },
        outputSchema: {
            branch: z.string().describe('Two-hour branch the time falls in'),
            neighborBranch: z.string().describe('Branch on the other side of the nearest boundary'),
            minutesToBoundary: z.number().describe('Minutes to the nearest branch boundary'),
            boundaryRisk: z.boolean().describe(`Within ${BOUNDARY_RISK_MINUTES} min of a boundary`),
        },
        annotations: { ...PURE_TOOL, title: 'Hour branch of a clock time' },
    }, async ({ hour, minute }) => {
        const hb = hourBranchContext(hour, minute);
        const boundaryRisk = hb.minutes <= BOUNDARY_RISK_MINUTES;
        return {
            content: [
                {
                    type: 'text',
                    text: `${hb.branch} — ${hb.minutes} min from the ${hb.neighbor} boundary${boundaryRisk ? ' (⚠ boundary risk: cast both candidates)' : ''}`,
                },
            ],
            structuredContent: { branch: hb.branch, neighborBranch: hb.neighbor, minutesToBoundary: hb.minutes, boundaryRisk },
        };
    });
    return server;
}
