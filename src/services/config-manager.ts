/**
 * Config Manager - Persistent configuration for Elegoo MCP Server
 * Stores printer configurations in ~/.elegoo/config.json
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

export interface SavedPrinter {
  id: string;
  name: string;
  ip: string;
  port: number;
  mainboardId?: string;
  addedAt: string;
  lastConnected?: string;
}

export interface ElegooConfig {
  version: string;
  defaultPrinterId?: string;
  printers: SavedPrinter[];
}

const CONFIG_DIR = path.join(os.homedir(), '.elegoo');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');
const CONFIG_VERSION = '1.0.0';

/**
 * Get default empty config
 */
function getDefaultConfig(): ElegooConfig {
  return {
    version: CONFIG_VERSION,
    printers: []
  };
}

/**
 * Ensure config directory exists
 */
async function ensureConfigDir(): Promise<void> {
  try {
    await fs.mkdir(CONFIG_DIR, { recursive: true });
  } catch (error) {
    // Directory might already exist
  }
}

/**
 * Load configuration from disk
 */
export async function loadConfig(): Promise<ElegooConfig> {
  try {
    await ensureConfigDir();
    const data = await fs.readFile(CONFIG_FILE, 'utf-8');
    const config = JSON.parse(data) as ElegooConfig;
    return config;
  } catch (error) {
    // Config doesn't exist or is invalid, return default
    return getDefaultConfig();
  }
}

/**
 * Save configuration to disk
 */
export async function saveConfig(config: ElegooConfig): Promise<void> {
  await ensureConfigDir();
  await fs.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf-8');
}

/**
 * Generate a unique ID for a printer
 */
function generatePrinterId(): string {
  return `printer_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
}

/**
 * Add a new printer to config
 */
export async function addPrinter(
  name: string,
  ip: string,
  port: number = 3030,
  mainboardId?: string
): Promise<SavedPrinter> {
  const config = await loadConfig();
  
  // Check if printer with same IP already exists
  const existing = config.printers.find(p => p.ip === ip && p.port === port);
  if (existing) {
    // Update existing printer
    existing.name = name;
    existing.mainboardId = mainboardId || existing.mainboardId;
    await saveConfig(config);
    return existing;
  }

  // Create new printer entry
  const printer: SavedPrinter = {
    id: generatePrinterId(),
    name,
    ip,
    port,
    mainboardId,
    addedAt: new Date().toISOString()
  };

  config.printers.push(printer);
  
  // If this is the first printer, make it default
  if (config.printers.length === 1) {
    config.defaultPrinterId = printer.id;
  }

  await saveConfig(config);
  return printer;
}

/**
 * Remove a printer from config
 */
export async function removePrinter(printerId: string): Promise<boolean> {
  const config = await loadConfig();
  const index = config.printers.findIndex(p => p.id === printerId || p.name === printerId || p.ip === printerId);
  
  if (index === -1) {
    return false;
  }

  const removed = config.printers.splice(index, 1)[0];
  
  // If we removed the default printer, set a new default
  if (config.defaultPrinterId === removed.id) {
    config.defaultPrinterId = config.printers.length > 0 ? config.printers[0].id : undefined;
  }

  await saveConfig(config);
  return true;
}

/**
 * Get all saved printers
 */
export async function getPrinters(): Promise<SavedPrinter[]> {
  const config = await loadConfig();
  return config.printers;
}

/**
 * Get a printer by ID, name, or IP
 */
export async function getPrinter(identifier: string): Promise<SavedPrinter | undefined> {
  const config = await loadConfig();
  return config.printers.find(
    p => p.id === identifier || p.name === identifier || p.ip === identifier
  );
}

/**
 * Get the default printer
 */
export async function getDefaultPrinter(): Promise<SavedPrinter | undefined> {
  const config = await loadConfig();
  if (!config.defaultPrinterId) {
    return config.printers[0]; // Return first printer if no default set
  }
  return config.printers.find(p => p.id === config.defaultPrinterId);
}

/**
 * Set the default printer
 */
export async function setDefaultPrinter(printerId: string): Promise<boolean> {
  const config = await loadConfig();
  const printer = config.printers.find(
    p => p.id === printerId || p.name === printerId || p.ip === printerId
  );
  
  if (!printer) {
    return false;
  }

  config.defaultPrinterId = printer.id;
  await saveConfig(config);
  return true;
}

/**
 * Update last connected time for a printer
 */
export async function updateLastConnected(printerId: string, mainboardId?: string): Promise<void> {
  const config = await loadConfig();
  const printer = config.printers.find(
    p => p.id === printerId || p.name === printerId || p.ip === printerId
  );
  
  if (printer) {
    printer.lastConnected = new Date().toISOString();
    if (mainboardId) {
      printer.mainboardId = mainboardId;
    }
    await saveConfig(config);
  }
}

/**
 * Update printer details
 */
export async function updatePrinter(
  printerId: string,
  updates: Partial<Pick<SavedPrinter, 'name' | 'ip' | 'port'>>
): Promise<SavedPrinter | undefined> {
  const config = await loadConfig();
  const printer = config.printers.find(
    p => p.id === printerId || p.name === printerId || p.ip === printerId
  );
  
  if (!printer) {
    return undefined;
  }

  if (updates.name) printer.name = updates.name;
  if (updates.ip) printer.ip = updates.ip;
  if (updates.port) printer.port = updates.port;

  await saveConfig(config);
  return printer;
}

/**
 * Check if any printers are configured
 */
export async function hasPrinters(): Promise<boolean> {
  const config = await loadConfig();
  return config.printers.length > 0;
}

/**
 * Get config file path (for debugging)
 */
export function getConfigPath(): string {
  return CONFIG_FILE;
}
