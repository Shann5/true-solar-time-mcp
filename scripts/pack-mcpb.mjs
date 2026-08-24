#!/usr/bin/env node
/**
 * Build the MCPB bundle (Claude Desktop extension) into build/mcpb/, then pack it.
 *
 * The bundle must be self-contained — Claude Desktop runs `node server/desktop.js`
 * with no install step — so the SDK and zod are copied in from node_modules.
 * Run via `npm run build:mcpb` (which compiles TypeScript first).
 */
import { cp, mkdir, rm, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'build', 'mcpb')

const runtimeDeps = ['@modelcontextprotocol/sdk', 'zod', 'zod-to-json-schema']

await rm(join(root, 'build'), { recursive: true, force: true })
await mkdir(join(out, 'server'), { recursive: true })

// Compiled server
await cp(join(root, 'dist'), join(out, 'server'), { recursive: true })

// Runtime dependencies (skip any that aren't installed — the SDK's own deps vary by version)
for (const dep of runtimeDeps) {
  const from = join(root, 'node_modules', dep)
  if (!existsSync(from)) continue
  await cp(from, join(out, 'server', 'node_modules', dep), { recursive: true })
}

// Manifest + icon at the bundle root
await cp(join(root, 'manifest.json'), join(out, 'manifest.json'))
await cp(join(root, 'assets', 'icon.png'), join(out, 'icon.png'))

// The bundle's server/ is CommonJS-hostile: dist is ESM, so it needs its own type marker
await writeFile(join(out, 'server', 'package.json'), JSON.stringify({ type: 'module' }, null, 2) + '\n')

const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'))
console.log(`packing ${manifest.name} ${manifest.version} …`)
execFileSync('npx', ['-y', '@anthropic-ai/mcpb@latest', 'pack', out, join(root, 'build', `${manifest.name}-${manifest.version}.mcpb`)], {
  stdio: 'inherit',
  cwd: root,
})
