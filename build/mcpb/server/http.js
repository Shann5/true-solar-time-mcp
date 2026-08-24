#!/usr/bin/env node
/**
 * Hosted streamable-HTTP entry. Stateless by design — the server is a pure
 * function of its inputs, so every POST gets a fresh server + transport and
 * no session is ever created (sessionIdGenerator: undefined). JSON responses
 * (enableJsonResponse) rather than SSE: simpler for clients, and immune to
 * proxy buffering — this endpoint is fronted by a Next.js rewrite at
 * https://auspiceoracle.com/mcp.
 *
 * No auth on purpose: the tool is deterministic public computation with no
 * secrets and no state. Rate limiting is the CDN's job.
 */
import { createServer as createHttpServer } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { buildServer } from './server.js';
const PORT = Number(process.env.PORT ?? 3009);
const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
    'Access-Control-Expose-Headers': 'Mcp-Session-Id, Mcp-Protocol-Version',
    'Access-Control-Max-Age': '86400',
};
const httpServer = createHttpServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method === 'OPTIONS') {
        res.writeHead(204, CORS).end();
        return;
    }
    if (url.pathname === '/healthz') {
        res.writeHead(200, { 'Content-Type': 'text/plain', ...CORS }).end('ok');
        return;
    }
    if (url.pathname !== '/mcp') {
        res.writeHead(404, { 'Content-Type': 'text/plain', ...CORS }).end('not found — the MCP endpoint is /mcp');
        return;
    }
    if (req.method !== 'POST') {
        // Stateless server: no SSE stream to GET, no session to DELETE
        res
            .writeHead(405, { 'Content-Type': 'application/json', Allow: 'POST, OPTIONS', ...CORS })
            .end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed: stateless server, POST only' }, id: null }));
        return;
    }
    for (const [k, v] of Object.entries(CORS))
        res.setHeader(k, v);
    const server = buildServer();
    const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
    });
    res.on('close', () => {
        transport.close();
        server.close();
    });
    try {
        await server.connect(transport);
        await transport.handleRequest(req, res);
    }
    catch (e) {
        console.error('request failed:', e);
        if (!res.headersSent) {
            res
                .writeHead(500, { 'Content-Type': 'application/json' })
                .end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null }));
        }
    }
});
httpServer.listen(PORT, '127.0.0.1', () => {
    console.log(`true-solar-time MCP (streamable HTTP, stateless) on http://127.0.0.1:${PORT}/mcp`);
});
