#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { buildServer } from "@tallyhand/mcp-server";

import { memoryContextFromEnv } from "./memory.js";

const ctx = memoryContextFromEnv("stdio");
serveStdio(() => buildServer(ctx));
