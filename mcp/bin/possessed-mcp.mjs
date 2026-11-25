#!/usr/bin/env node
// stdio MCP server. stdout is the protocol channel: never print to it; diagnostics go to stderr.
import '../src/register.mjs' // TypeScript-source resolver; must load before any repo .ts file
const { createPossessedServer } = await import('../src/server.ts')
const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js')

await createPossessedServer().connect(new StdioServerTransport())
console.error('possessed-mcp ready (stdio)')
