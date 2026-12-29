export const SERVICE_UUID = "000018f0-0000-1000-8000-00805f9b34fb";
export const WRITE_CHAR_UUID = "00002af1-0000-1000-8000-00805f9b34fb";
export const NOTIFY_CHAR_UUID = "00002af0-0000-1000-8000-00805f9b34fb";

export const PRINTHEAD_PX = 96;
export const BYTES_PER_ROW = 12;
/** Printhead resolution: 203 dpi. */
export const DOTS_PER_MM = 8;
export const CHUNK_SIZE = 200;
export const CHUNK_DELAY_MS = 20;

/** USB ids of the D11s (interface class 7 / subclass 1 / protocol 2, see docs/PROTOCOL.md). */
export const USB_VID = 0x09c5;
export const USB_PID = 0x0200;
/** wMaxPacketSize of both bulk endpoints. */
export const USB_MAX_PACKET_SIZE = 64;
/** Bulk OUT chunk. Deliberately not a multiple of USB_MAX_PACKET_SIZE. */
export const USB_CHUNK_SIZE = 4000;
/** Bulk IN read size. A multiple of the packet size; the device ends the transfer early. */
export const USB_READ_SIZE = 512;
/** Bulk transfers are flow controlled with NAKs, but the firmware buffer stays small. */
export const USB_CHUNK_DELAY_MS = 20;

export const CMD = {
  getModel: [0x10, 0xff, 0x20, 0xf0],
  getFirmware: [0x10, 0xff, 0x20, 0xf1],
  getSerial: [0x10, 0xff, 0x20, 0xf2],
  getBattery: [0x10, 0xff, 0x50, 0xf1],
  getStatus: [0x10, 0xff, 0x40],
  getShutdownTime: [0x10, 0xff, 0x13],
  setDensity: (level: number) => [0x10, 0xff, 0x10, 0x00, level],
  setPaperType: (type: number) => [0x10, 0xff, 0x84, type],
  setShutdownTime: (mins: number) => [0x10, 0xff, 0x12, (mins >> 8) & 0xff, mins & 0xff],
  enablePrinter: [0x10, 0xff, 0xfe, 0x01],
  stopPrint: [0x10, 0xff, 0xfe, 0x45],
  formFeed: [0x1d, 0x0c],
  /** adjustPositionAuto in the vendor SDK: brackets a gapped label batch. */
  adjustPositionStart: [0x1f, 0x11, 0x51],
  adjustPositionEnd: [0x1f, 0x11, 0x50],
  factoryReset: [0x10, 0xff, 0x04],
} as const;

export const FICHERO_CLIENT_DEFAULTS = {
  packetIntervalMs: 20,
} as const;
