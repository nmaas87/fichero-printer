import { BleTransport } from "./ble_transport";
import { UsbTransport } from "./usb_transport";
import type { ConnectionInfo, ConnectionType } from "./types";

/**
 * Byte pipe between the app and the printer. Every transport carries the very
 * same command stream (docs/PROTOCOL.md), so all protocol logic stays in
 * FicheroClient and only the pipe differs.
 */
export interface PrinterTransport {
  readonly type: ConnectionType;
  /** Biggest buffer passed to write() in one call. */
  readonly chunkSize: number;
  /** Pause between write() calls while raster data is streamed, in ms. */
  readonly chunkDelayMs: number;

  /** Opens the link, asking the user which device to use. Resolves with device details. */
  connect(): Promise<ConnectionInfo>;
  /** Closes the link. Never throws, cleanup is best effort. */
  disconnect(): Promise<void>;
  write(data: Uint8Array): Promise<void>;
  /** Sets the sink for every chunk of bytes the printer sends back. */
  onData(handler: (data: Uint8Array) => void): void;
  /** Sets the sink for an unexpected link loss (unplug, printer shutdown). */
  onDisconnected(handler: () => void): void;
}

export function createTransport(type: ConnectionType): PrinterTransport {
  switch (type) {
    case "bluetooth":
      return new BleTransport();
    case "usb":
      return new UsbTransport();
  }
}
