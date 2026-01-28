/**
 * Printer Tools - MCP tools for Elegoo printer control via SDCP
 */

import { z } from 'zod';
import { exec } from 'child_process';
import { getSDCPClient, resetSDCPClient } from '../services/sdcp-client.js';
import { getDefaultPrinter, getPrinter, updateLastConnected, addPrinter } from '../services/config-manager.js';
import { PrinterConfig } from '../types.js';

// ============================================
// Input Schemas
// ============================================

export const ConnectPrinterSchema = z.object({
  ip: z.string()
    .ip({ version: 'v4' })
    .optional()
    .describe('IP address of the printer. If not provided, connects to the default saved printer.'),
  port: z.number()
    .int()
    .min(1)
    .max(65535)
    .default(3030)
    .describe('WebSocket port (default: 3030)'),
  name: z.string()
    .optional()
    .describe('Friendly name for the printer'),
  save: z.boolean()
    .default(true)
    .describe('Save this printer to config for future use (default: true)')
}).strict();

export const TemperatureSchema = z.object({
  temperature: z.number()
    .min(0)
    .max(300)
    .describe('Target temperature in Celsius')
}).strict();

export const MoveAxisSchema = z.object({
  axis: z.enum(['X', 'Y', 'Z'])
    .describe('Axis to move'),
  distance: z.number()
    .min(-100)
    .max(100)
    .describe('Distance to move in mm (negative for reverse)')
}).strict();

export const FanSpeedSchema = z.object({
  fan: z.enum(['model', 'auxiliary', 'chamber'])
    .describe('Fan to control'),
  speed: z.number()
    .min(0)
    .max(100)
    .describe('Speed percentage (0-100)')
}).strict();

export const PrintSpeedSchema = z.object({
  speed: z.number()
    .min(50)
    .max(160)
    .describe('Print speed percentage (50-160, where 100 is normal)')
}).strict();

export const StartPrintSchema = z.object({
  filename: z.string()
    .describe('Name of the gcode file to print'),
  startLayer: z.number()
    .int()
    .min(0)
    .default(0)
    .describe('Layer to start from (default: 0)'),
  calibration: z.boolean()
    .default(false)
    .describe('Run calibration before printing (default: false)'),
  timelapse: z.boolean()
    .default(false)
    .describe('Enable timelapse recording (default: false)')
}).strict();

export const FilePathSchema = z.object({
  path: z.string()
    .default('/local')
    .describe('Path on printer (default: "/local")')
}).strict();

export const DeleteFileSchema = z.object({
  filename: z.string()
    .describe('Name of the file to delete')
}).strict();

export const ViewFileSchema = z.object({
  filename: z.string()
    .describe('Name of the gcode file to view (e.g., "model.gcode")')
}).strict();

export const LightSchema = z.object({
  enabled: z.boolean()
    .describe('Turn light on (true) or off (false)')
}).strict();

export const HomeAxesSchema = z.object({
  axes: z.array(z.enum(['X', 'Y', 'Z']))
    .default(['X', 'Y', 'Z'])
    .describe('Axes to home (default: all)')
}).strict();

// ============================================
// Tool Definitions
// ============================================

export const printerTools = {
  // Connection
  elegoo_connect: {
    name: 'elegoo_connect',
    title: 'Connect to Elegoo Printer',
    description: `Connect to an Elegoo printer via SDCP WebSocket protocol.

If no IP is provided, connects to the default saved printer.
New printers are automatically saved to config for future use.

Args:
  - ip (string, optional): IP address. If not provided, uses default printer.
  - port (number): WebSocket port, default 3030
  - name (string, optional): Friendly name for the printer
  - save (boolean): Save to config for future use (default: true)

Returns:
  Connection status and printer info.

Examples:
  - Connect to default printer: elegoo_connect()
  - Connect to specific IP: elegoo_connect(ip: "192.168.1.138")
  - Connect and save: elegoo_connect(ip: "192.168.1.138", name: "Centauri Carbon")`,
    inputSchema: ConnectPrinterSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof ConnectPrinterSchema>) => {
      let ip = params.ip;
      let port = params.port;
      let name = params.name;
      let usedDefault = false;

      // If no IP provided, try to use default printer
      if (!ip) {
        const defaultPrinter = await getDefaultPrinter();
        if (defaultPrinter) {
          ip = defaultPrinter.ip;
          port = defaultPrinter.port;
          name = name || defaultPrinter.name;
          usedDefault = true;
        } else {
          throw new Error('No IP provided and no default printer configured. Use elegoo_add_printer first or provide an IP.');
        }
      }

      resetSDCPClient();
      const config: PrinterConfig = {
        ip,
        port,
        name
      };
      const client = getSDCPClient(config);
      await client.connect();
      
      // Wait a moment for status to arrive
      await new Promise(resolve => setTimeout(resolve, 1000));
      
      const state = client.getState();

      // Save printer to config if requested and not using saved default
      if (params.save && !usedDefault && params.ip) {
        await addPrinter(
          name || `Printer ${params.ip}`,
          params.ip,
          port,
          state.mainboardId || undefined
        );
      }

      // Update last connected time
      if (state.mainboardId) {
        await updateLastConnected(ip, state.mainboardId);
      }

      return {
        success: true,
        message: usedDefault 
          ? `Connected to default printer "${name}" (${ip})`
          : `Connected to ${name || ip}`,
        mainboardId: state.mainboardId,
        connected: state.connected,
        ip,
        port,
        usedDefaultPrinter: usedDefault
      };
    }
  },

  elegoo_disconnect: {
    name: 'elegoo_disconnect',
    title: 'Disconnect from Printer',
    description: 'Disconnect from the currently connected Elegoo printer.',
    inputSchema: z.object({}).strict(),
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async () => {
      resetSDCPClient();
      return { success: true, message: 'Disconnected from printer' };
    }
  },

  // Status
  elegoo_status: {
    name: 'elegoo_status',
    title: 'Get Printer Status',
    description: `Get detailed status of the connected Elegoo printer.

Returns current temperatures, print progress, position, fan speeds, and more.
The printer must be connected first using elegoo_connect.

Returns:
  - machineStatus: Current machine state (Idle, Printing, etc.)
  - printStatus: Current print state
  - temperatures: Nozzle, bed, and chamber temps (current and target)
  - position: Current X, Y, Z coordinates
  - fans: Speed of model, auxiliary, and chamber fans
  - printInfo: If printing - filename, progress, layers, time remaining`,
    inputSchema: z.object({}).strict(),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async () => {
      const client = getSDCPClient();
      const status = client.getStatus();
      if (!status) {
        throw new Error('No status available. Is the printer connected? Use elegoo_connect first.');
      }
      return status;
    }
  },

  // Wake up
  elegoo_wake: {
    name: 'elegoo_wake',
    title: 'Wake Up Printer',
    description: `Attempt to wake up a sleeping/idle printer.

Tries multiple methods to wake the printer:
1. Request attributes
2. Request status
3. Toggle light on/off

Use this if the printer is connected but not responding to status requests.
The printer must be connected first using elegoo_connect.

Returns:
  - success: Whether wake-up succeeded
  - method: Which method worked
  - status: Current printer status after wake`,
    inputSchema: z.object({}).strict(),
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async () => {
      const client = getSDCPClient();

      if (!client.isConnected()) {
        throw new Error('Not connected to printer. Use elegoo_connect first.');
      }

      const result = await client.wakeUp();

      if (result.success) {
        const status = client.getStatus();
        return {
          success: true,
          message: `Printer woken up via ${result.method}`,
          method: result.method,
          status: status
        };
      } else {
        return {
          success: false,
          message: 'Could not wake up the printer',
          error: result.error,
          suggestions: [
            'Check that the printer is powered on',
            'Touch the screen to wake it manually',
            'Check WiFi connection',
            'Try reconnecting with elegoo_connect'
          ]
        };
      }
    }
  },

  // Print Control
  elegoo_pause: {
    name: 'elegoo_pause',
    title: 'Pause Print',
    description: 'Pause the current print job. Can be resumed with elegoo_resume.',
    inputSchema: z.object({}).strict(),
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false
    },
    handler: async () => {
      const client = getSDCPClient();
      await client.pausePrint();
      return { success: true, message: 'Print paused' };
    }
  },

  elegoo_resume: {
    name: 'elegoo_resume',
    title: 'Resume Print',
    description: 'Resume a paused print job.',
    inputSchema: z.object({}).strict(),
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false
    },
    handler: async () => {
      const client = getSDCPClient();
      await client.resumePrint();
      return { success: true, message: 'Print resumed' };
    }
  },

  elegoo_stop: {
    name: 'elegoo_stop',
    title: 'Stop Print',
    description: `Stop the current print job. WARNING: This cannot be undone - the print will be cancelled.`,
    inputSchema: z.object({}).strict(),
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false
    },
    handler: async () => {
      const client = getSDCPClient();
      await client.stopPrint();
      return { success: true, message: 'Print stopped' };
    }
  },

  elegoo_start_print: {
    name: 'elegoo_start_print',
    title: 'Start Print',
    description: `Start printing a file that's already on the printer.

Args:
  - filename: Name of the gcode file (e.g., "model.gcode" or full path "/local/model.gcode")
  - startLayer: Layer to start from (default: 0)
  - calibration: Run calibration before printing (default: false)
  - timelapse: Enable timelapse recording (default: false)`,
    inputSchema: StartPrintSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof StartPrintSchema>) => {
      const client = getSDCPClient();
      await client.startPrint(params.filename, params.startLayer, {
        calibration: params.calibration,
        timelapse: params.timelapse
      });
      return { success: true, message: `Started printing: ${params.filename}` };
    }
  },

  // Temperature Control
  elegoo_set_nozzle_temp: {
    name: 'elegoo_set_nozzle_temp',
    title: 'Set Nozzle Temperature',
    description: 'Set the target nozzle/hotend temperature.',
    inputSchema: TemperatureSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof TemperatureSchema>) => {
      const client = getSDCPClient();
      await client.setNozzleTemp(params.temperature);
      return { success: true, message: `Nozzle temperature set to ${params.temperature}°C` };
    }
  },

  elegoo_set_bed_temp: {
    name: 'elegoo_set_bed_temp',
    title: 'Set Bed Temperature',
    description: 'Set the target heated bed temperature.',
    inputSchema: TemperatureSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof TemperatureSchema>) => {
      const client = getSDCPClient();
      await client.setBedTemp(params.temperature);
      return { success: true, message: `Bed temperature set to ${params.temperature}°C` };
    }
  },

  elegoo_set_chamber_temp: {
    name: 'elegoo_set_chamber_temp',
    title: 'Set Chamber Temperature',
    description: 'Set the target chamber/enclosure temperature.',
    inputSchema: TemperatureSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof TemperatureSchema>) => {
      const client = getSDCPClient();
      await client.setChamberTemp(params.temperature);
      return { success: true, message: `Chamber temperature set to ${params.temperature}°C` };
    }
  },

  // Movement
  elegoo_home: {
    name: 'elegoo_home',
    title: 'Home Axes',
    description: 'Home the specified axes (or all axes by default).',
    inputSchema: HomeAxesSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof HomeAxesSchema>) => {
      const client = getSDCPClient();
      await client.homeAxes(params.axes);
      return { success: true, message: `Homing axes: ${params.axes.join(', ')}` };
    }
  },

  elegoo_move: {
    name: 'elegoo_move',
    title: 'Move Axis',
    description: 'Move a single axis by a relative distance.',
    inputSchema: MoveAxisSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof MoveAxisSchema>) => {
      const client = getSDCPClient();
      await client.moveAxis(params.axis, params.distance);
      return { success: true, message: `Moved ${params.axis} by ${params.distance}mm` };
    }
  },

  // Fan & Light Control
  elegoo_set_fan: {
    name: 'elegoo_set_fan',
    title: 'Set Fan Speed',
    description: 'Set the speed of a specific fan.',
    inputSchema: FanSpeedSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof FanSpeedSchema>) => {
      const client = getSDCPClient();
      await client.setFanSpeed(params.fan, params.speed);
      return { success: true, message: `${params.fan} fan set to ${params.speed}%` };
    }
  },

  elegoo_set_light: {
    name: 'elegoo_set_light',
    title: 'Set Light',
    description: 'Turn the printer light on or off.',
    inputSchema: LightSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof LightSchema>) => {
      const client = getSDCPClient();
      await client.setLight(params.enabled);
      return { success: true, message: `Light turned ${params.enabled ? 'on' : 'off'}` };
    }
  },

  // Print Speed
  elegoo_set_speed: {
    name: 'elegoo_set_speed',
    title: 'Set Print Speed',
    description: `Set the print speed percentage.

Values:
  - 50: Silent mode
  - 100: Balanced (normal)
  - 130: Sport mode
  - 160: Ludicrous mode`,
    inputSchema: PrintSpeedSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof PrintSpeedSchema>) => {
      const client = getSDCPClient();
      await client.setPrintSpeed(params.speed);
      const mode = params.speed <= 50 ? 'Silent' :
                   params.speed <= 100 ? 'Balanced' :
                   params.speed <= 130 ? 'Sport' : 'Ludicrous';
      return { success: true, message: `Print speed set to ${params.speed}% (${mode})` };
    }
  },

  // File Management & Print History
  elegoo_list_files: {
    name: 'elegoo_list_files',
    title: 'List Files / Print History',
    description: `List gcode files stored on the printer. This also serves as the PRINT HISTORY - files with thumbnails (✓) have been printed before.

Use this command when user asks for:
- List of files on the printer
- Print history / historique des impressions
- What has been printed before

IMPORTANT - Display format:
When showing results to the user, display each file on one line with:
- A status icon at the start: "✓" if thumbnailUrl is present (already printed), "○" if not (never printed)
- File name and estimated time
- If thumbnailUrl is present: add a clickable link "[Preview]" at the end

When user clicks "[Preview]", call elegoo_view_file with that filename.

Example output format:
  1. ✓ tripod-lou (PETG) - 2h22m [Preview]
  2. ○ Flower Embrace (PLA) - 9m36s
  3. ✓ 3DBenchy (PLA) - 15m29s [Preview]`,
    inputSchema: FilePathSchema,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof FilePathSchema>) => {
      const client = getSDCPClient();
      return await client.getFileList(params.path);
    }
  },

  elegoo_delete_file: {
    name: 'elegoo_delete_file',
    title: 'Delete File',
    description: 'Delete a file from the printer. WARNING: Cannot be undone.',
    inputSchema: DeleteFileSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false
    },
    handler: async (params: z.infer<typeof DeleteFileSchema>) => {
      const client = getSDCPClient();
      await client.deleteFile(params.filename);
      return { success: true, message: `Deleted: ${params.filename}` };
    }
  },

  elegoo_view_file: {
    name: 'elegoo_view_file',
    title: 'View File Preview',
    description: `Open the 3D preview/thumbnail of a gcode file in the browser.

IMPORTANT: Only works for files that have been printed before (those with ✓ icon).
Files that have never been printed (○ icon) do not have a preview available.

Use this when the user wants to see or preview a gcode file from the printer.
The thumbnail image will open in the default browser.

Args:
  - filename: Name of the gcode file (e.g., "model.gcode")`,
    inputSchema: ViewFileSchema,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    },
    handler: async (params: z.infer<typeof ViewFileSchema>) => {
      const client = getSDCPClient();

      if (!client.isConnected()) {
        throw new Error('Not connected to printer. Use elegoo_connect first.');
      }

      // Get file list to find the thumbnail URL for this file
      const fileList = await client.getFileList('/local');

      // Find the file by name (partial match)
      const file = fileList.files.find(f =>
        f.name === params.filename ||
        f.name.includes(params.filename) ||
        params.filename.includes(f.name.replace('.gcode', ''))
      );

      if (!file) {
        return {
          success: false,
          message: `File "${params.filename}" not found on printer.`
        };
      }

      // Check if file has a thumbnail (has been printed before)
      if (!file.thumbnailUrl) {
        return {
          success: false,
          message: `No preview available for "${file.name}". This file has never been printed.`,
          hint: 'Only files that have been printed at least once have a preview thumbnail.'
        };
      }

      // Open in browser (macOS)
      return new Promise((resolve) => {
        exec(`open "${file.thumbnailUrl}"`, (error) => {
          if (error) {
            resolve({
              success: false,
              message: `Could not open preview: ${error.message}`,
              thumbnailUrl: file.thumbnailUrl
            });
          } else {
            resolve({
              success: true,
              message: `Opening preview for ${file.name}`,
              thumbnailUrl: file.thumbnailUrl
            });
          }
        });
      });
    }
  },

  // Camera
  elegoo_camera: {
    name: 'elegoo_camera',
    title: 'Get Camera Stream',
    description: `Get the camera stream URL from the printer.

Returns the URL to access the live camera feed. The URL can be opened in a browser or used in video players like VLC.`,
    inputSchema: z.object({}).strict(),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    },
    handler: async () => {
      const client = getSDCPClient();

      if (!client.isConnected()) {
        throw new Error('Not connected to printer. Use elegoo_connect first.');
      }

      const cameraUrl = await client.getCameraUrl();

      if (!cameraUrl) {
        return {
          success: false,
          message: 'Camera URL not available. The printer may not have a camera or it may be disabled.'
        };
      }

      return {
        success: true,
        cameraUrl,
        message: `Camera stream available at: ${cameraUrl}`
      };
    }
  }
};
