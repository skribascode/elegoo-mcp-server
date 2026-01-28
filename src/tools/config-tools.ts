/**
 * Config Tools - MCP tools for managing printer configurations
 */

import { z } from 'zod';
import {
  addPrinter,
  removePrinter,
  getPrinters,
  getPrinter,
  getDefaultPrinter,
  setDefaultPrinter,
  updatePrinter,
  hasPrinters,
  getConfigPath
} from '../services/config-manager.js';

// ============================================
// Input Schemas
// ============================================

export const AddPrinterSchema = z.object({
  name: z.string()
    .min(1)
    .max(50)
    .describe('Friendly name for the printer (e.g., "Centauri Carbon", "Atelier")'),
  ip: z.string()
    .ip({ version: 'v4' })
    .describe('Local IP address of the printer (e.g., "192.168.1.138")'),
  port: z.number()
    .int()
    .min(1)
    .max(65535)
    .default(3030)
    .describe('WebSocket port (default: 3030)'),
  setAsDefault: z.boolean()
    .default(true)
    .describe('Set this printer as the default (default: true)')
}).strict();

export const RemovePrinterSchema = z.object({
  identifier: z.string()
    .describe('Printer ID, name, or IP address to remove')
}).strict();

export const SetDefaultSchema = z.object({
  identifier: z.string()
    .describe('Printer ID, name, or IP address to set as default')
}).strict();

export const UpdatePrinterSchema = z.object({
  identifier: z.string()
    .describe('Printer ID, name, or IP address to update'),
  name: z.string()
    .min(1)
    .max(50)
    .optional()
    .describe('New name for the printer'),
  ip: z.string()
    .ip({ version: 'v4' })
    .optional()
    .describe('New IP address'),
  port: z.number()
    .int()
    .min(1)
    .max(65535)
    .optional()
    .describe('New port')
}).strict();

// ============================================
// Tool Definitions
// ============================================

export const configTools = {
  elegoo_add_printer: {
    name: 'elegoo_add_printer',
    title: 'Add Printer',
    description: `Add a new Elegoo printer to your saved configuration.

This saves the printer so you don't need to enter the IP each time.
The configuration is stored in ~/.elegoo/config.json

Args:
  - name: Friendly name for the printer
  - ip: Local IP address of the printer
  - port: WebSocket port (default: 3030)
  - setAsDefault: Set as default printer (default: true)

Returns:
  The saved printer entry.`,
    inputSchema: AddPrinterSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof AddPrinterSchema>) => {
      const printer = await addPrinter(params.name, params.ip, params.port);
      
      if (params.setAsDefault) {
        await setDefaultPrinter(printer.id);
      }
      
      return {
        success: true,
        message: `Printer "${params.name}" saved successfully`,
        printer,
        isDefault: params.setAsDefault,
        configPath: getConfigPath()
      };
    }
  },

  elegoo_remove_printer: {
    name: 'elegoo_remove_printer',
    title: 'Remove Printer',
    description: `Remove a printer from your saved configuration.

Args:
  - identifier: Printer ID, name, or IP address

Returns:
  Success status.`,
    inputSchema: RemovePrinterSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof RemovePrinterSchema>) => {
      const printer = await getPrinter(params.identifier);
      if (!printer) {
        throw new Error(`Printer not found: "${params.identifier}"`);
      }
      
      const removed = await removePrinter(params.identifier);
      
      return {
        success: removed,
        message: removed 
          ? `Printer "${printer.name}" (${printer.ip}) removed` 
          : `Failed to remove printer`
      };
    }
  },

  elegoo_list_printers: {
    name: 'elegoo_list_printers',
    title: 'List Saved Printers',
    description: `List all saved printers in your configuration.

Returns:
  All configured printers with their details.`,
    inputSchema: z.object({}).strict(),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async () => {
      const printers = await getPrinters();
      const defaultPrinter = await getDefaultPrinter();
      
      if (printers.length === 0) {
        return {
          count: 0,
          printers: [],
          message: 'No printers configured. Use elegoo_add_printer to add one.',
          configPath: getConfigPath()
        };
      }
      
      return {
        count: printers.length,
        defaultPrinterId: defaultPrinter?.id,
        printers: printers.map(p => ({
          ...p,
          isDefault: p.id === defaultPrinter?.id
        })),
        configPath: getConfigPath()
      };
    }
  },

  elegoo_set_default: {
    name: 'elegoo_set_default',
    title: 'Set Default Printer',
    description: `Set which printer to use by default when connecting.

Args:
  - identifier: Printer ID, name, or IP address

Returns:
  Success status.`,
    inputSchema: SetDefaultSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof SetDefaultSchema>) => {
      const printer = await getPrinter(params.identifier);
      if (!printer) {
        throw new Error(`Printer not found: "${params.identifier}"`);
      }
      
      await setDefaultPrinter(printer.id);
      
      return {
        success: true,
        message: `Default printer set to "${printer.name}" (${printer.ip})`,
        printer
      };
    }
  },

  elegoo_update_printer: {
    name: 'elegoo_update_printer',
    title: 'Update Printer',
    description: `Update a saved printer's configuration (name, IP, or port).

Args:
  - identifier: Printer ID, name, or IP address to update
  - name: New name (optional)
  - ip: New IP address (optional)
  - port: New port (optional)

Returns:
  Updated printer configuration.`,
    inputSchema: UpdatePrinterSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof UpdatePrinterSchema>) => {
      const { identifier, ...updates } = params;
      
      // Filter out undefined values
      const cleanUpdates: { name?: string; ip?: string; port?: number } = {};
      if (updates.name) cleanUpdates.name = updates.name;
      if (updates.ip) cleanUpdates.ip = updates.ip;
      if (updates.port) cleanUpdates.port = updates.port;
      
      if (Object.keys(cleanUpdates).length === 0) {
        throw new Error('No updates provided. Specify at least one of: name, ip, port');
      }
      
      const printer = await updatePrinter(identifier, cleanUpdates);
      
      if (!printer) {
        throw new Error(`Printer not found: "${identifier}"`);
      }
      
      return {
        success: true,
        message: `Printer "${printer.name}" updated`,
        printer
      };
    }
  }
};
