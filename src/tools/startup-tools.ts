/**
 * Startup Tools - Onboarding and initialization for Elegoo MCP Server
 */

import { z } from 'zod';
import { 
  getPrinters, 
  getDefaultPrinter, 
  addPrinter,
  setDefaultPrinter,
  hasPrinters 
} from '../services/config-manager.js';
import { getSDCPClient, resetSDCPClient } from '../services/sdcp-client.js';
import { PrinterConfig } from '../types.js';

// ============================================
// Input Schemas
// ============================================

export const StartupSchema = z.object({}).strict();

export const SetupPrinterSchema = z.object({
  ip: z.string()
    .ip({ version: 'v4' })
    .describe('Local IP address of the printer (e.g., "192.168.1.138")'),
  name: z.string()
    .min(1)
    .max(50)
    .default('Elegoo Printer')
    .describe('Friendly name for the printer'),
  port: z.number()
    .int()
    .min(1)
    .max(65535)
    .default(3030)
    .describe('WebSocket port (default: 3030)')
}).strict();

export const SelectPrinterSchema = z.object({
  identifier: z.string()
    .describe('Printer name, IP, or ID to select and connect')
}).strict();

// ============================================
// Helper: Try to connect to a printer
// ============================================

async function tryConnect(ip: string, port: number, name: string): Promise<{ connected: boolean; error?: string }> {
  try {
    resetSDCPClient();
    const config: PrinterConfig = { ip, port, name };
    const client = getSDCPClient(config);
    await client.connect();
    await new Promise(resolve => setTimeout(resolve, 1000));
    return { connected: client.isConnected() };
  } catch (error) {
    return { connected: false, error: (error as Error).message };
  }
}

// ============================================
// Tool Definitions
// ============================================

export const startupTools = {
  elegoo_start: {
    name: 'elegoo_start',
    title: 'Start Elegoo MCP',
    description: `Initialize Elegoo MCP and show welcome message.

Call this when user wants to start using Elegoo MCP (e.g., "start elegoo", "launch printer").

Returns:
  - If no printers: Prompts to add a printer with elegoo_setup
  - If 1 printer: Connects automatically
  - If multiple printers: Lists all printers and asks user to choose with elegoo_select

IMPORTANT: When multiple printers are available, you MUST ask the user which one to use before proceeding. Do NOT auto-connect to default.

This is the main entry point for the Elegoo MCP experience.`,
    inputSchema: StartupSchema,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async () => {
      const printers = await getPrinters();
      const defaultPrinter = await getDefaultPrinter();

      // No printers configured
      if (printers.length === 0) {
        return {
          status: 'setup_required',
          message: 'Welcome to Elegoo MCP!',
          detail: 'No printer configured. Please provide the local IP address of your Elegoo printer.',
          action: 'Use elegoo_setup with your printer IP to continue.',
          hint: 'You can find the IP in your printer network settings or on your router.'
        };
      }

      // Multiple printers - ask user to choose
      if (printers.length > 1) {
        return {
          status: 'select_printer',
          message: 'Elegoo MCP - Multiple printers available',
          detail: 'Please choose which printer to use for this session.',
          printers: printers.map((p, index) => ({
            number: index + 1,
            name: p.name,
            ip: p.ip,
            id: p.id,
            isDefault: defaultPrinter?.id === p.id
          })),
          action: 'Ask the user which printer they want to use, then call elegoo_select with their choice.',
          hint: 'User can switch printers anytime by saying "connect to [printer name]"'
        };
      }

      // Single printer - connect automatically
      if (defaultPrinter) {
        const connectionResult = await tryConnect(
          defaultPrinter.ip,
          defaultPrinter.port,
          defaultPrinter.name
        );

        if (connectionResult.connected) {
          // Get current status
          const client = getSDCPClient();
          const status = client.getStatus();

          const response: Record<string, unknown> = {
            status: 'ready',
            message: 'Elegoo MCP ready!',
            printer: {
              name: defaultPrinter.name,
              ip: defaultPrinter.ip,
              port: defaultPrinter.port,
              connected: true
            }
          };

          // Add print info if printing
          if (status?.printInfo?.filename) {
            response.currentPrint = {
              filename: status.printInfo.filename,
              progress: `${status.printInfo.progress}%`,
              layer: `${status.printInfo.currentLayer}/${status.printInfo.totalLayers}`,
              status: status.printStatus
            };
            response.detail = `Printing: ${status.printInfo.filename} (${status.printInfo.progress}%)`;
          } else {
            response.detail = 'Printer connected and ready.';
          }

          return response;
        } else {
          // Couldn't connect
          return {
            status: 'connection_failed',
            message: 'Elegoo MCP - Connection failed',
            printer: {
              name: defaultPrinter.name,
              ip: defaultPrinter.ip,
              port: defaultPrinter.port,
              connected: false
            },
            error: connectionResult.error,
            detail: `Could not connect to "${defaultPrinter.name}" (${defaultPrinter.ip}). Check that the printer is on and on the same network.`,
            suggestions: [
              'Check that the printer is powered on',
              'Check network connection',
              'IP may have changed - use elegoo_update_printer to update it'
            ]
          };
        }
      }

      // Has printers but no default (shouldn't happen, but handle it)
      return {
        status: 'select_printer',
        message: 'Elegoo MCP - Select a printer',
        printers: printers.map(p => ({ name: p.name, ip: p.ip, id: p.id })),
        action: 'Use elegoo_select to choose a printer.'
      };
    }
  },

  elegoo_setup: {
    name: 'elegoo_setup',
    title: 'Setup New Printer',
    description: `Setup a new printer for first-time use or add another printer.

Call this when:
- No printers are configured yet
- User wants to add a new printer
- User provides an IP address for a new printer

Args:
  - ip: Local IP address of the printer
  - name: Friendly name (default: "Elegoo Printer")
  - port: WebSocket port (default: 3030)

Returns connection status and welcome message.`,
    inputSchema: SetupPrinterSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof SetupPrinterSchema>) => {
      // Try to connect first
      const connectionResult = await tryConnect(params.ip, params.port, params.name);

      if (!connectionResult.connected) {
        return {
          status: 'connection_failed',
          message: `Could not connect to ${params.ip}`,
          error: connectionResult.error,
          detail: 'Check that the printer is powered on and the IP is correct.',
          suggestions: [
            'Check that the printer is powered on',
            'Check that you are on the same WiFi network',
            'Verify the IP in the printer settings'
          ]
        };
      }

      // Connection successful - save the printer
      const client = getSDCPClient();
      const state = client.getState();
      
      const savedPrinter = await addPrinter(
        params.name,
        params.ip,
        params.port,
        state.mainboardId || undefined
      );
      
      await setDefaultPrinter(savedPrinter.id);

      // Get status for response
      const status = client.getStatus();
      
      const response: Record<string, unknown> = {
        status: 'ready',
        message: `"${params.name}" configured and connected!`,
        printer: {
          id: savedPrinter.id,
          name: savedPrinter.name,
          ip: savedPrinter.ip,
          port: savedPrinter.port,
          mainboardId: state.mainboardId,
          connected: true
        },
        detail: 'Printer saved. It will be used automatically next time.'
      };

      // Add print info if printing
      if (status?.printInfo?.filename) {
        response.currentPrint = {
          filename: status.printInfo.filename,
          progress: `${status.printInfo.progress}%`,
          layer: `${status.printInfo.currentLayer}/${status.printInfo.totalLayers}`
        };
      }

      return response;
    }
  },

  elegoo_select: {
    name: 'elegoo_select',
    title: 'Select Printer',
    description: `Select and connect to a saved printer.

Use when user wants to switch between multiple saved printers.

Args:
  - identifier: Printer name, IP, or ID

Returns connection status.`,
    inputSchema: SelectPrinterSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof SelectPrinterSchema>) => {
      const printers = await getPrinters();
      const printer = printers.find(p => 
        p.id === params.identifier || 
        p.name.toLowerCase() === params.identifier.toLowerCase() || 
        p.ip === params.identifier
      );

      if (!printer) {
        return {
          status: 'not_found',
          message: `Printer "${params.identifier}" not found`,
          availablePrinters: printers.map(p => ({ name: p.name, ip: p.ip })),
          hint: 'Use elegoo_setup to add a new printer.'
        };
      }

      // Try to connect
      const connectionResult = await tryConnect(printer.ip, printer.port, printer.name);

      if (!connectionResult.connected) {
        return {
          status: 'connection_failed',
          message: `Could not connect to "${printer.name}"`,
          printer: { name: printer.name, ip: printer.ip },
          error: connectionResult.error,
          detail: 'Check that the printer is powered on and accessible.'
        };
      }

      // Set as default
      await setDefaultPrinter(printer.id);

      const client = getSDCPClient();
      const status = client.getStatus();

      const response: Record<string, unknown> = {
        status: 'ready',
        message: `Connected to "${printer.name}"`,
        printer: {
          name: printer.name,
          ip: printer.ip,
          connected: true
        }
      };

      if (status?.printInfo?.filename) {
        response.currentPrint = {
          filename: status.printInfo.filename,
          progress: `${status.printInfo.progress}%`
        };
      }

      return response;
    }
  }
};
