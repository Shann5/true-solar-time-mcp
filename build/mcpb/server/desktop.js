#!/usr/bin/env node
/**
 * Desktop-extension entry (MCPB bundle for Claude Desktop).
 *
 * Local tools (offline, computed in-process): true_solar_time, hour_branch.
 * Remote tools (thin client over https://auspiceoracle.com/mcp/bazi):
 * cast_chart, personality_sketch, compose_sketch — see remote.ts for the
 * privacy contract (single stateless request, nothing stored).
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { buildServer } from './server.js';
import { registerRemoteTools } from './remote.js';
const server = buildServer({
    name: 'auspice-bazi',
    version: '1.2.0',
    title: 'Auspice BaZi — Chart & Personality Sketch',
    websiteUrl: 'https://auspiceoracle.com/en/chart',
});
registerRemoteTools(server);
await server.connect(new StdioServerTransport());
