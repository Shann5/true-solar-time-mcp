#!/usr/bin/env node
/**
 * MCP server, stdio entry — for local clients (`npx -y true-solar-time-mcp`).
 * A hosted streamable-HTTP endpoint of the same server lives at
 * https://auspiceoracle.com/mcp (see http.ts).
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { buildServer } from './server.js';
const transport = new StdioServerTransport();
await buildServer().connect(transport);
