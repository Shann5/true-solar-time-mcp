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
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
export declare function registerRemoteTools(server: McpServer): void;
