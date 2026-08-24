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
/**
 * @param identity overrides for the desktop-extension build, which ships extra
 * (remote) tools and therefore introduces itself under its own name.
 */
export declare function buildServer(identity?: {
    name: string;
    version: string;
    title: string;
    websiteUrl: string;
}): McpServer;
