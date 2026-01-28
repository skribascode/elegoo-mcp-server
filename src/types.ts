/**
 * Elegoo MCP Server - Types & Interfaces
 * SDCP Protocol types for Elegoo Centauri printers
 */

// ============================================
// SDCP Protocol Types
// ============================================

export interface SDCPStatus {
  CurrentStatus: number[];
  TimeLapseStatus: number;
  PlatFormType: number;
  TempOfHotbed: number;
  TempOfNozzle: number;
  TempOfBox: number;
  TempTargetHotbed: number;
  TempTargetNozzle: number;
  TempTargetBox: number;
  CurrenCoord: string; // Note: typo in protocol "CurrenCoord" not "CurrentCoord"
  CurrentFanSpeed: {
    ModelFan: number;
    AuxiliaryFan: number;
    BoxFan: number;
  };
  ZOffset: number;
  LightStatus: {
    SecondLight: number;
    RgbLight: number[];
  };
  PrintInfo: SDCPPrintInfo;
}

export interface SDCPPrintInfo {
  Status: number;
  CurrentLayer: number;
  TotalLayer: number;
  CurrentTicks: number;
  TotalTicks: number;
  Filename: string;
  TaskId: string;
  PrintSpeedPct: number;
  Progress: number;
  Thumbnail?: string;
}

export interface SDCPMessage {
  Status?: SDCPStatus;
  MainboardID: string;
  TimeStamp: number;
  Topic: string;
}

export interface SDCPRequest {
  Id: string;
  Data: {
    Cmd: number;
    Data: Record<string, unknown> | null;
    RequestID: string;
    MainboardID: string;
    TimeStamp: number;
    From: number;
  };
}

export interface SDCPResponse {
  Id: string;
  Data: {
    Cmd: number;
    Data: {
      Ack: number;
      [key: string]: unknown;
    };
    RequestID: string;
    MainboardID: string;
    TimeStamp: number;
  };
  Topic: string;
}

// SDCP Command codes for Elegoo Centauri Carbon
// Reference: https://github.com/WalkerFrederick/sdcp-centauri-carbon
export enum SDCPCommand {
  // Status & Info
  GET_STATUS = 0,
  GET_ATTRIBUTES = 1,

  // Print control
  START_PRINT = 128,
  PAUSE_PRINT = 129,
  CANCEL_PRINT = 130,  // Stop/Cancel
  RESUME_PRINT = 131,

  // File operations
  GET_FILE_LIST = 258,

  // Print history
  GET_PRINT_HISTORY = 320,

  // Camera
  GET_CAMERA_URL = 386,

  // Light control
  SET_LIGHT = 403

  // NOTE: Temperature, fan, movement, and speed commands are NOT documented
  // for Centauri Carbon and may not be supported via SDCP
}

// SDCP Machine Status codes
export enum SDCPMachineStatus {
  IDLE = 0,
  PRINTING = 1,
  FILE_TRANSFERRING = 2,
  CALIBRATING = 3,
  DEVICE_TESTING = 4
}

// SDCP Print Status codes
export enum SDCPPrintStatus {
  IDLE = 0,
  HOMING = 1,
  DROPPING = 2,
  EXPOSURING = 3,
  LIFTING = 4,
  PAUSING = 5,
  PAUSED = 6,
  STOPPING = 7,
  STOPPED = 8,
  COMPLETE = 9,
  FILE_CHECKING = 10,
  // FDM specific
  PREPARING = 11,
  ZEROING = 12,
  PRINTING = 13
}

// SDCP Ack codes
export enum SDCPAck {
  SUCCESS = 0,
  INVALID_COMMAND = 1,
  PRINTER_BUSY = 2,
  HARDWARE_ERROR = 3,
  FILE_ERROR = 4,
  PERMISSION_DENIED = 5
}

// ============================================
// Printer Configuration
// ============================================

export interface PrinterConfig {
  ip: string;
  port: number;
  name?: string;
  mainboardId?: string;
}

export interface PrinterState {
  connected: boolean;
  mainboardId: string;
  name: string;
  status: SDCPStatus | null;
  lastUpdate: Date | null;
}

// ============================================
// MCP Tool Response Types
// ============================================

export interface PrinterStatusResponse {
  connected: boolean;
  name: string;
  mainboardId: string;
  machineStatus: string;
  printStatus: string;
  temperatures: {
    nozzle: { current: number; target: number };
    bed: { current: number; target: number };
    chamber: { current: number; target: number };
  };
  position: { x: number; y: number; z: number };
  fans: {
    model: number;
    auxiliary: number;
    chamber: number;
  };
  printInfo?: {
    filename: string;
    progress: number;
    currentLayer: number;
    totalLayers: number;
    elapsedTime: number;
    remainingTime: number;
    speed: number;
    thumbnailUrl?: string;
  };
}

export interface FileListResponse {
  files: {
    name: string;
    size: number;
    layerCount: number;
    creationTime: string;
    thumbnailUrl?: string;
  }[];
  folders?: string[];
  totalCount: number;
  currentPath?: string;
}
