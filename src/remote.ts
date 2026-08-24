/**
 * Remote tools — thin client over the hosted Auspice BaZi endpoint.
 *
 * The full chart-casting engine is not part of this open-source package
 * (it runs server-side at auspiceoracle.com). These tools forward the call
 * over HTTPS and pass the result through unchanged, so the desktop extension
 * offers the complete experience — true solar time locally, casting and the
 * personality-sketch flow remotely — while this repository stays a faithful,
 * self-contained implementation of the solar-time step.
 *
 * Privacy: the birth details you pass are sent to auspiceoracle.com for the
 * single stateless request and are not stored — no account, no auth, no
 * server-side persistence. Policy: https://auspiceoracle.com/en/privacy
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

const ENDPOINT = 'https://auspiceoracle.com/mcp/bazi'
const TIMEOUT_MS = 15_000

/** Network tools: still read-only and idempotent, but they do leave the machine. */
const REMOTE_TOOL = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const

const LANG = z
  .enum(['en', 'zh'])
  .optional()
  .describe("Language of the rendered output — pass the language the user is conversing in. Defaults to 'en'.")

const BIRTH_INPUT = {
  year: z.number().int().min(1900).max(2100).describe('Birth year, Gregorian calendar (engine ephemeris covers 1900–2100)'),
  month: z.number().int().min(1).max(12).describe('Birth month, 1–12'),
  day: z.number().int().min(1).max(31).describe('Birth day of month, 1–31'),
  hour: z.number().int().min(0).max(23).describe('Recorded wall-clock hour, 24-hour format'),
  minute: z.number().int().min(0).max(59).describe('Recorded wall-clock minute, 0–59'),
  timeZone: z.string().describe("IANA time zone of the birthplace, e.g. 'Asia/Shanghai', 'America/Vancouver'"),
  longitude: z
    .number()
    .min(-180)
    .max(180)
    .describe('Birthplace longitude in degrees, east positive (Beijing ≈ 116.4, Vancouver ≈ -123.1)'),
  lang: LANG,
}

type ToolResult = {
  content: Array<{ type: 'text'; text: string }>
  structuredContent?: Record<string, unknown>
  isError?: boolean
}

/** One stateless JSON-RPC call; the hosted server needs no session and no auth. */
async function callRemote(tool: string, args: Record<string, unknown>): Promise<ToolResult> {
  let res: Response
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (e) {
    return {
      content: [
        {
          type: 'text',
          text: `Could not reach ${ENDPOINT} (${e instanceof Error ? e.message : String(e)}). This tool needs network access; true_solar_time and hour_branch keep working offline.`,
        },
      ],
      isError: true,
    }
  }
  if (!res.ok) {
    return { content: [{ type: 'text', text: `Remote endpoint returned HTTP ${res.status}.` }], isError: true }
  }
  const body = (await res.json()) as { result?: ToolResult; error?: { message?: string } }
  if (body.error || !body.result) {
    return { content: [{ type: 'text', text: `Remote error: ${body.error?.message ?? 'empty result'}` }], isError: true }
  }
  // Pass the hosted result through untouched — text, structured content, and error flag alike.
  return body.result
}

export function registerRemoteTools(server: McpServer): void {
  server.registerTool(
    'cast_chart',
    {
      title: 'Cast a BaZi chart (true solar time first)',
      description:
        'Cast a BaZi / Four Pillars chart the right way round: true solar time correction FIRST, then the four ' +
        'pillars with hidden stems and Na Yin, day master identity, and luck cycles — plus a comparison against ' +
        'raw clock time showing exactly what calculators that skip the correction would get wrong. Returns a ' +
        'formatted scroll — begin your reply with it EXACTLY as returned, in a code block; never show the raw ' +
        'JSON. Runs remotely on the production Auspice Oracle engine (auspiceoracle.com); the birth details are ' +
        'used for this one stateless request and not stored. Facts only: no strength verdicts, no favorable ' +
        'elements, no interpretation.',
      inputSchema: {
        ...BIRTH_INPUT,
        gender: z.enum(['male', 'female']).describe('Sets luck-cycle direction (a charting convention, not an identity statement)'),
      },
      annotations: { ...REMOTE_TOOL, title: 'Cast a BaZi chart (true solar time first)' },
    },
    async (args) => callRemote('cast_chart', args)
  )

  server.registerTool(
    'personality_sketch',
    {
      title: 'Personality sketch (step 1 of 2)',
      description:
        'Step 1 of 2 for a personality sketch. Casts the chart remotely and returns the chart facts plus a fill-in ' +
        'template (象 image / 里 beneath / 行 practice) for YOU, the assistant, to write — a short literary sketch ' +
        'grounded only in the returned facts, within the stated limits. Step 2: pass your three texts to ' +
        'compose_sketch and present its framed sheet verbatim. Birth details are used for this one stateless ' +
        'request and not stored.',
      inputSchema: BIRTH_INPUT,
      annotations: { ...REMOTE_TOOL, title: 'Personality sketch (step 1 of 2)' },
    },
    async (args) => callRemote('personality_sketch', args)
  )

  server.registerTool(
    'compose_sketch',
    {
      title: 'Compose the sketch sheet (step 2 of 2)',
      description:
        'Step 2 of 2 for a personality sketch: submit the three sections you wrote after personality_sketch ' +
        '(image / beneath / practice, same lang) and receive the finished framed sheet — fixed mirror line, ' +
        'limits, quotation, link and signature assembled server-side. Present the returned sheet to the user ' +
        'VERBATIM; do not edit or add to it. Rejects fills that stray into forbidden territory (Ten Gods, ' +
        'strength, favorable elements, luck cycles) — rewrite and resubmit if that happens.',
      inputSchema: {
        ...BIRTH_INPUT,
        image: z.string().min(10).max(600).describe('Your 象 section: the day-master image, two or three sentences'),
        beneath: z.string().min(10).max(400).describe('Your 里 section: one visible-vs-hidden-stems contrast, one sentence'),
        practice: z.string().min(4).max(160).describe('Your 行 section: one small self-observation to try today, imperative'),
      },
      annotations: { ...REMOTE_TOOL, title: 'Compose the sketch sheet (step 2 of 2)' },
    },
    async (args) => callRemote('compose_sketch', args)
  )
}
