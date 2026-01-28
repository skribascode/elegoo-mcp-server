#!/usr/bin/env node
/**
 * Elegoo MCP Server
 *
 * A local MCP server for controlling Elegoo Centauri printers via SDCP protocol.
 *
 * 100% local - no cloud dependencies!
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { startupTools } from './tools/startup-tools.js';
import { configTools } from './tools/config-tools.js';
import { printerTools } from './tools/printer-tools.js';

// Server metadata
const SERVER_NAME = 'elegoo-mcp-server';
const SERVER_VERSION = '1.0.0';

// Create MCP server
const server = new McpServer({
  name: SERVER_NAME,
  version: SERVER_VERSION
});

// ============================================
// Helper function to register tools
// ============================================

type ToolDefinition = {
  name: string;
  title: string;
  description: string;
  inputSchema: z.ZodType<unknown>;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
  handler: (params: unknown) => Promise<unknown>;
};

function registerTool(tool: ToolDefinition) {
  server.registerTool(
    tool.name,
    {
      title: tool.title,
      description: tool.description,
      inputSchema: tool.inputSchema,
      annotations: tool.annotations
    },
    async (params) => {
      try {
        const result = await tool.handler(params);
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }]
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: `Error: ${(error as Error).message}` }],
          isError: true
        };
      }
    }
  );
}

// ============================================
// Register Startup Tools (onboarding)
// ============================================

registerTool(startupTools.elegoo_start as ToolDefinition);
registerTool(startupTools.elegoo_setup as ToolDefinition);
registerTool(startupTools.elegoo_select as ToolDefinition);

// ============================================
// Register Config Tools (printer management)
// ============================================

registerTool(configTools.elegoo_add_printer as ToolDefinition);
registerTool(configTools.elegoo_remove_printer as ToolDefinition);
registerTool(configTools.elegoo_list_printers as ToolDefinition);
registerTool(configTools.elegoo_set_default as ToolDefinition);
registerTool(configTools.elegoo_update_printer as ToolDefinition);

// ============================================
// Register Printer Tools (printer control)
// Only tools supported by Centauri Carbon SDCP
// ============================================

registerTool(printerTools.elegoo_connect as ToolDefinition);
registerTool(printerTools.elegoo_disconnect as ToolDefinition);
registerTool(printerTools.elegoo_status as ToolDefinition);
registerTool(printerTools.elegoo_wake as ToolDefinition);
registerTool(printerTools.elegoo_pause as ToolDefinition);
registerTool(printerTools.elegoo_resume as ToolDefinition);
registerTool(printerTools.elegoo_stop as ToolDefinition);
registerTool(printerTools.elegoo_start_print as ToolDefinition);
registerTool(printerTools.elegoo_set_light as ToolDefinition);
registerTool(printerTools.elegoo_list_files as ToolDefinition);
registerTool(printerTools.elegoo_view_file as ToolDefinition);
registerTool(printerTools.elegoo_camera as ToolDefinition);

// NOTE: Temperature, fan, movement, speed, and file deletion
// are NOT supported via SDCP on Centauri Carbon

// ============================================
// Start Server
// ============================================

async function main() {
  console.error(`Starting ${SERVER_NAME} v${SERVER_VERSION}`);
  console.error('100% local - no cloud dependencies!');
  console.error('');
  console.error('Supported tools for Centauri Carbon:');
  console.error('  Startup: elegoo_start, elegoo_setup, elegoo_select');
  console.error('  Config: elegoo_add_printer, elegoo_remove_printer, elegoo_list_printers, ...');
  console.error('  Printer: elegoo_connect, elegoo_status, elegoo_pause, elegoo_resume, elegoo_stop, elegoo_start_print, elegoo_set_light, elegoo_list_files');
  console.error('');
  console.error('Config stored in: ~/.elegoo/config.json');
  console.error('');

  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error('MCP server running on stdio');
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
