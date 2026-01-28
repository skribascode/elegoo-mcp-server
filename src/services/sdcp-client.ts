/**
 * SDCP Client - WebSocket client for Elegoo printers
 * Implements the SDCP v3.0.0 protocol for Centauri Carbon and compatible printers
 */

import WebSocket from 'ws';
import { v4 as uuidv4 } from 'uuid';
import {
  SDCPMessage,
  SDCPRequest,
  SDCPResponse,
  SDCPStatus,
  SDCPCommand,
  SDCPAck,
  SDCPMachineStatus,
  SDCPPrintStatus,
  PrinterConfig,
  PrinterState,
  PrinterStatusResponse,
  FileListResponse
} from '../types.js';

export class SDCPClient {
  private ws: WebSocket | null = null;
  private config: PrinterConfig;
  private state: PrinterState;
  private messageHandlers: Map<string, (response: SDCPResponse) => void> = new Map();
  private statusCallback?: (status: SDCPStatus) => void;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 2000;

  constructor(config: PrinterConfig) {
    this.config = {
      ...config,
      port: config.port || 3030
    };
    this.state = {
      connected: false,
      mainboardId: '',
      name: config.name || 'Elegoo Printer',
      status: null,
      lastUpdate: null
    };
  }

  /**
   * Connect to the printer via WebSocket
   */
  async connect(): Promise<boolean> {
    return new Promise((resolve, reject) => {
      const url = `ws://${this.config.ip}:${this.config.port}/websocket`;
      
      console.error(`[SDCP] Connecting to ${url}...`);
      
      this.ws = new WebSocket(url);

      this.ws.on('open', () => {
        console.error('[SDCP] Connected!');
        this.state.connected = true;
        this.reconnectAttempts = 0;
        resolve(true);
      });

      this.ws.on('message', (data: WebSocket.Data) => {
        this.handleMessage(data.toString());
      });

      this.ws.on('close', () => {
        console.error('[SDCP] Connection closed');
        this.state.connected = false;
        this.attemptReconnect();
      });

      this.ws.on('error', (error) => {
        console.error('[SDCP] WebSocket error:', error.message);
        if (!this.state.connected) {
          reject(error);
        }
      });

      // Timeout after 10 seconds
      setTimeout(() => {
        if (!this.state.connected) {
          this.ws?.close();
          reject(new Error('Connection timeout'));
        }
      }, 10000);
    });
  }

  /**
   * Disconnect from the printer
   */
  disconnect(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.state.connected = false;
  }

  /**
   * Handle incoming WebSocket messages
   */
  private handleMessage(data: string): void {
    try {
      const message = JSON.parse(data) as SDCPMessage | SDCPResponse;

      // Check if it's a status update
      if ('Status' in message && message.Status) {
        this.state.status = message.Status;
        this.state.mainboardId = message.MainboardID;
        this.state.lastUpdate = new Date();
        
        if (this.statusCallback) {
          this.statusCallback(message.Status);
        }
      }

      // Check if it's a response to a request
      if ('Data' in message && message.Data && 'RequestID' in message.Data) {
        const handler = this.messageHandlers.get(message.Data.RequestID);
        if (handler) {
          handler(message as SDCPResponse);
          this.messageHandlers.delete(message.Data.RequestID);
        }
      }
    } catch (error) {
      console.error('[SDCP] Error parsing message:', error);
    }
  }

  /**
   * Attempt to reconnect to the printer
   */
  private attemptReconnect(): void {
    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++;
      console.error(`[SDCP] Reconnecting (attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts})...`);
      setTimeout(() => this.connect().catch(() => {}), this.reconnectDelay);
    }
  }

  /**
   * Send a command to the printer
   */
  private async sendCommand(cmd: SDCPCommand, data: Record<string, unknown> | null = null): Promise<SDCPResponse> {
    return new Promise((resolve, reject) => {
      if (!this.ws || !this.state.connected) {
        reject(new Error('Not connected to printer'));
        return;
      }

      const requestId = uuidv4().replace(/-/g, '');
      const request: SDCPRequest = {
        Id: uuidv4().replace(/-/g, ''),
        Data: {
          Cmd: cmd,
          Data: data,
          RequestID: requestId,
          MainboardID: this.state.mainboardId || this.config.mainboardId || '',
          TimeStamp: Math.floor(Date.now() / 1000),
          From: 1 // 1 = Web client
        }
      };

      // Register response handler
      const timeout = setTimeout(() => {
        this.messageHandlers.delete(requestId);
        reject(new Error('Command timeout'));
      }, 30000);

      this.messageHandlers.set(requestId, (response) => {
        clearTimeout(timeout);
        if (response.Data.Data.Ack === SDCPAck.SUCCESS) {
          resolve(response);
        } else {
          reject(new Error(this.getAckErrorMessage(response.Data.Data.Ack)));
        }
      });

      // Send the command
      this.ws.send(JSON.stringify(request));
    });
  }

  /**
   * Get human-readable error message for ACK code
   */
  private getAckErrorMessage(ack: number): string {
    switch (ack) {
      case SDCPAck.INVALID_COMMAND:
        return 'Invalid command or parameters';
      case SDCPAck.PRINTER_BUSY:
        return 'Printer is busy or in wrong state';
      case SDCPAck.HARDWARE_ERROR:
        return 'Hardware error or safety interlock';
      case SDCPAck.FILE_ERROR:
        return 'File system error';
      case SDCPAck.PERMISSION_DENIED:
        return 'Permission denied';
      default:
        return `Unknown error (code: ${ack})`;
    }
  }

  /**
   * Get human-readable machine status
   */
  private getMachineStatusString(status: number): string {
    switch (status) {
      case SDCPMachineStatus.IDLE:
        return 'Idle';
      case SDCPMachineStatus.PRINTING:
        return 'Printing';
      case SDCPMachineStatus.FILE_TRANSFERRING:
        return 'File Transferring';
      case SDCPMachineStatus.CALIBRATING:
        return 'Calibrating';
      case SDCPMachineStatus.DEVICE_TESTING:
        return 'Device Testing';
      default:
        return `Unknown (${status})`;
    }
  }

  /**
   * Get human-readable print status
   */
  private getPrintStatusString(status: number): string {
    switch (status) {
      case SDCPPrintStatus.IDLE:
        return 'Idle';
      case SDCPPrintStatus.HOMING:
        return 'Homing';
      case SDCPPrintStatus.PREPARING:
        return 'Preparing';
      case SDCPPrintStatus.ZEROING:
        return 'Zeroing';
      case SDCPPrintStatus.PRINTING:
        return 'Printing';
      case SDCPPrintStatus.PAUSING:
        return 'Pausing';
      case SDCPPrintStatus.PAUSED:
        return 'Paused';
      case SDCPPrintStatus.STOPPING:
        return 'Stopping';
      case SDCPPrintStatus.STOPPED:
        return 'Stopped';
      case SDCPPrintStatus.COMPLETE:
        return 'Complete';
      case SDCPPrintStatus.FILE_CHECKING:
        return 'Checking File';
      default:
        return `Unknown (${status})`;
    }
  }

  /**
   * Set callback for status updates
   */
  onStatusUpdate(callback: (status: SDCPStatus) => void): void {
    this.statusCallback = callback;
  }

  /**
   * Check if connected
   */
  isConnected(): boolean {
    return this.state.connected;
  }

  /**
   * Get current printer state
   */
  getState(): PrinterState {
    return { ...this.state };
  }

  // ============================================
  // Public API - Printer Control
  // ============================================

  /**
   * Get formatted printer status
   */
  getStatus(): PrinterStatusResponse | null {
    if (!this.state.status) {
      return null;
    }

    const status = this.state.status;
    const coords = status.CurrenCoord.split(',').map(parseFloat);

    const response: PrinterStatusResponse = {
      connected: this.state.connected,
      name: this.state.name,
      mainboardId: this.state.mainboardId,
      machineStatus: this.getMachineStatusString(status.CurrentStatus[0] || 0),
      printStatus: this.getPrintStatusString(status.PrintInfo.Status),
      temperatures: {
        nozzle: { current: status.TempOfNozzle, target: status.TempTargetNozzle },
        bed: { current: status.TempOfHotbed, target: status.TempTargetHotbed },
        chamber: { current: status.TempOfBox, target: status.TempTargetBox }
      },
      position: {
        x: coords[0] || 0,
        y: coords[1] || 0,
        z: coords[2] || 0
      },
      fans: {
        model: status.CurrentFanSpeed.ModelFan,
        auxiliary: status.CurrentFanSpeed.AuxiliaryFan,
        chamber: status.CurrentFanSpeed.BoxFan
      }
    };

    // Add print info if printing
    if (status.PrintInfo.Filename) {
      response.printInfo = {
        filename: status.PrintInfo.Filename,
        progress: status.PrintInfo.Progress,
        currentLayer: status.PrintInfo.CurrentLayer,
        totalLayers: status.PrintInfo.TotalLayer,
        elapsedTime: status.PrintInfo.CurrentTicks,
        remainingTime: status.PrintInfo.TotalTicks - status.PrintInfo.CurrentTicks,
        speed: status.PrintInfo.PrintSpeedPct,
        thumbnailUrl: status.PrintInfo.TaskId
          ? `http://${this.config.ip}/board-resource/history_image/${status.PrintInfo.TaskId}.png`
          : undefined
      };
    }

    return response;
  }

  /**
   * Pause the current print
   */
  async pausePrint(): Promise<void> {
    await this.sendCommand(SDCPCommand.PAUSE_PRINT);
  }

  /**
   * Resume a paused print
   */
  async resumePrint(): Promise<void> {
    await this.sendCommand(SDCPCommand.RESUME_PRINT);
  }

  /**
   * Cancel/Stop the current print
   */
  async stopPrint(): Promise<void> {
    await this.sendCommand(SDCPCommand.CANCEL_PRINT);
  }

  /**
   * Start a print job
   * Requires full file path (e.g., /local/filename.gcode) and Centauri-specific parameters
   * Reference: https://github.com/WalkerFrederick/sdcp-centauri-carbon
   */
  async startPrint(
    filename: string,
    startLayer: number = 0,
    options: {
      calibration?: boolean;
      timelapse?: boolean;
      platformType?: number;
    } = {}
  ): Promise<void> {
    // Ensure filename has full path - default to /local/ if not specified
    let fullPath = filename;
    if (!filename.startsWith('/')) {
      fullPath = `/local/${filename}`;
    }

    await this.sendCommand(SDCPCommand.START_PRINT, {
      Filename: fullPath,
      StartLayer: startLayer,
      Calibration_switch: options.calibration ? 1 : 0,
      PrintPlatformType: options.platformType ?? 0,
      Tlp_Switch: options.timelapse ? 1 : 0
    });
  }

  // ============================================
  // NOTE: The following commands are NOT supported via SDCP on Centauri Carbon
  // Temperature, fan, movement, and speed commands are not documented
  // and will throw an error if called.
  // ============================================

  /**
   * Set nozzle temperature - NOT SUPPORTED on Centauri Carbon via SDCP
   */
  async setNozzleTemp(_temperature: number): Promise<void> {
    throw new Error('Temperature control is not supported via SDCP on Centauri Carbon. Use the printer touchscreen.');
  }

  /**
   * Set bed temperature - NOT SUPPORTED on Centauri Carbon via SDCP
   */
  async setBedTemp(_temperature: number): Promise<void> {
    throw new Error('Temperature control is not supported via SDCP on Centauri Carbon. Use the printer touchscreen.');
  }

  /**
   * Set chamber temperature - NOT SUPPORTED on Centauri Carbon via SDCP
   */
  async setChamberTemp(_temperature: number): Promise<void> {
    throw new Error('Temperature control is not supported via SDCP on Centauri Carbon. Use the printer touchscreen.');
  }

  /**
   * Home axes - NOT SUPPORTED on Centauri Carbon via SDCP
   */
  async homeAxes(_axes: ('X' | 'Y' | 'Z')[] = ['X', 'Y', 'Z']): Promise<void> {
    throw new Error('Movement control is not supported via SDCP on Centauri Carbon. Use the printer touchscreen.');
  }

  /**
   * Move axis - NOT SUPPORTED on Centauri Carbon via SDCP
   */
  async moveAxis(_axis: 'X' | 'Y' | 'Z', _distance: number): Promise<void> {
    throw new Error('Movement control is not supported via SDCP on Centauri Carbon. Use the printer touchscreen.');
  }

  /**
   * Set fan speed - NOT SUPPORTED on Centauri Carbon via SDCP
   */
  async setFanSpeed(_fan: 'model' | 'auxiliary' | 'chamber', _speed: number): Promise<void> {
    throw new Error('Fan control is not supported via SDCP on Centauri Carbon. Use the printer touchscreen.');
  }

  /**
   * Set print speed percentage - NOT SUPPORTED on Centauri Carbon via SDCP
   */
  async setPrintSpeed(_speedPercent: number): Promise<void> {
    throw new Error('Speed control is not supported via SDCP on Centauri Carbon. Use the printer touchscreen.');
  }

  /**
   * Toggle light
   */
  async setLight(enabled: boolean): Promise<void> {
    await this.sendCommand(SDCPCommand.SET_LIGHT, {
      LightStatus: {
        SecondLight: enabled,
        RgbLight: [0, 0, 0]
      }
    });
  }

  /**
   * Get printer attributes (can wake up sleeping printer)
   */
  async getAttributes(): Promise<SDCPResponse> {
    return await this.sendCommand(SDCPCommand.GET_ATTRIBUTES);
  }

  /**
   * Request status update (can wake up sleeping printer)
   */
  async requestStatus(): Promise<SDCPResponse> {
    return await this.sendCommand(SDCPCommand.GET_STATUS);
  }

  /**
   * Attempt to wake up a sleeping printer
   * Tries multiple methods: get_attributes, get_status, toggle light
   */
  async wakeUp(): Promise<{ success: boolean; method?: string; error?: string }> {
    const methods = [
      { name: 'get_attributes', fn: () => this.getAttributes() },
      { name: 'get_status', fn: () => this.requestStatus() },
      { name: 'light_toggle', fn: async () => {
        await this.setLight(true);
        await new Promise(resolve => setTimeout(resolve, 500));
        await this.setLight(false);
      }}
    ];

    for (const method of methods) {
      try {
        await method.fn();
        // Wait a bit for status to update
        await new Promise(resolve => setTimeout(resolve, 1000));
        if (this.state.status) {
          return { success: true, method: method.name };
        }
      } catch (error) {
        // Continue to next method
        console.error(`[SDCP] Wake method ${method.name} failed:`, (error as Error).message);
      }
    }

    return { success: false, error: 'All wake methods failed' };
  }

  /**
   * Fetch thumbnail list from printer HTTP server
   * Returns map of timestamp -> UUID for matching with files
   */
  private async fetchThumbnailMap(): Promise<Map<number, string>> {
    const thumbnailMap = new Map<number, string>();

    try {
      const response = await fetch(`http://${this.config.ip}/board-resource/history_image/`);
      const html = await response.text();

      // Parse HTML to extract UUIDs and their timestamps
      // Format: <a href="UUID.png">UUID.png</a></td><td name=TIMESTAMP>
      const regex = /href="([a-f0-9-]{36})\.png"[^<]*<\/a><\/td><td name=(\d+)/g;
      let match;
      while ((match = regex.exec(html)) !== null) {
        const uuid = match[1];
        const timestamp = parseInt(match[2], 10);
        thumbnailMap.set(timestamp, uuid);
      }
    } catch (error) {
      console.error('[SDCP] Error fetching thumbnail list:', (error as Error).message);
    }

    return thumbnailMap;
  }

  /**
   * Get file list from printer
   * Returns files with name (full path) and type (0=folder, 1=file)
   * Matches thumbnails by timestamp when available
   */
  async getFileList(path: string = '/local'): Promise<FileListResponse> {
    const response = await this.sendCommand(SDCPCommand.GET_FILE_LIST, {
      Url: path
    });

    const fileList = (response.Data.Data as { FileList?: unknown[] }).FileList || [];

    // Fetch thumbnail map for matching
    const thumbnailMap = await this.fetchThumbnailMap();

    // Filter to only files (type 1), not folders (type 0)
    const files = fileList
      .filter((f: unknown) => {
        const file = f as { type?: number };
        return file.type === 1;
      })
      .map((f: unknown) => {
        const file = f as { name?: string; type?: number; CreateTime?: number };
        const fullPath = String(file.name || '');
        // Extract just the filename from the full path
        const filename = fullPath.split('/').pop() || fullPath;
        const createTime = file.CreateTime || 0;

        // Try to find matching thumbnail by timestamp (within 10 seconds)
        let thumbnailUuid: string | undefined;
        for (const [timestamp, uuid] of thumbnailMap) {
          if (Math.abs(timestamp - createTime) <= 10) {
            thumbnailUuid = uuid;
            break;
          }
        }

        return {
          name: filename,
          path: fullPath,
          type: 'file' as const,
          createTime,
          thumbnailUuid
        };
      });

    // Also include folders for navigation
    const folders = fileList
      .filter((f: unknown) => {
        const file = f as { type?: number };
        return file.type === 0;
      })
      .map((f: unknown) => {
        const file = f as { name?: string };
        const fullPath = String(file.name || '');
        const foldername = fullPath.split('/').pop() || fullPath;
        return {
          name: foldername,
          path: fullPath,
          type: 'folder' as const
        };
      });

    return {
      files: files.map(f => ({
        name: f.name,
        size: 0, // Not provided by SDCP
        layerCount: 0, // Not provided by SDCP
        creationTime: '', // Not provided by SDCP
        thumbnailUrl: f.thumbnailUuid
          ? `http://${this.config.ip}/board-resource/history_image/${f.thumbnailUuid}.png`
          : undefined
      })),
      folders: folders.map(f => f.name),
      totalCount: files.length,
      currentPath: path
    };
  }

  /**
   * Delete a file from the printer - NOT SUPPORTED on Centauri Carbon via SDCP
   */
  async deleteFile(_filename: string): Promise<void> {
    throw new Error('File deletion is not supported via SDCP on Centauri Carbon. Use the printer touchscreen.');
  }

  /**
   * Get camera stream URL
   * Requires Enable: 1 to activate camera on Centauri Carbon
   * Returns MJPEG stream URL using configured IP (not hardcoded from response)
   */
  async getCameraUrl(): Promise<string> {
    const response = await this.sendCommand(SDCPCommand.GET_CAMERA_URL, {
      Enable: 1
    });
    const data = response.Data.Data as { VideoUrl?: string; Url?: string };
    const videoPath = data.VideoUrl || data.Url || '';

    if (!videoPath) {
      return '';
    }

    // Extract port and path from response, but use config IP
    // Response format: "192.168.x.x:3031/video" or just "ip:port/path"
    const match = videoPath.match(/:(\d+)(\/.*)?$/);
    if (match) {
      const port = match[1];
      const path = match[2] || '';
      return `http://${this.config.ip}:${port}${path}`;
    }

    // Fallback: if no port found, use as-is with config IP
    return `http://${this.config.ip}:3031/video`;
  }

  /**
   * Get print history
   */
  async getPrintHistory(): Promise<unknown[]> {
    const response = await this.sendCommand(SDCPCommand.GET_PRINT_HISTORY);
    return (response.Data.Data as { History?: unknown[] }).History || [];
  }
}

// Export singleton factory
let clientInstance: SDCPClient | null = null;

export function getSDCPClient(config?: PrinterConfig): SDCPClient {
  if (!clientInstance && config) {
    clientInstance = new SDCPClient(config);
  }
  if (!clientInstance) {
    throw new Error('SDCP client not initialized. Call with config first.');
  }
  return clientInstance;
}

export function resetSDCPClient(): void {
  if (clientInstance) {
    clientInstance.disconnect();
    clientInstance = null;
  }
}
