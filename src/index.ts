#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";

// stdio transport: stdout carries the protocol, so diagnostics go to stderr only.
const server = createServer();
await server.connect(new StdioServerTransport());
console.error("mcp-brazil-erp running on stdio");
