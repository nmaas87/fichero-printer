import { CHUNK_DELAY_MS, CHUNK_SIZE, NOTIFY_CHAR_UUID, SERVICE_UUID, WRITE_CHAR_UUID } from "./constants";
import type { PrinterTransport } from "./transport";
import type { ConnectionInfo, ConnectionType } from "./types";

/** GATT pipe: 2af1 write characteristic, 2af0 notify characteristic. */
export class BleTransport implements PrinterTransport {
  readonly type: ConnectionType = "bluetooth";
  readonly chunkSize = CHUNK_SIZE;
  readonly chunkDelayMs = CHUNK_DELAY_MS;

  private device: BluetoothDevice | null = null;
  private writeChar: BluetoothRemoteGATTCharacteristic | null = null;
  private dataHandler: ((data: Uint8Array) => void) | null = null;
  private disconnectedHandler: (() => void) | null = null;

  static isSupported(): boolean {
    return typeof navigator !== "undefined" && "bluetooth" in navigator;
  }

  onData(handler: (data: Uint8Array) => void): void {
    this.dataHandler = handler;
  }

  onDisconnected(handler: () => void): void {
    this.disconnectedHandler = handler;
  }

  async connect(): Promise<ConnectionInfo> {
    let device: BluetoothDevice;

    try {
      device = await navigator.bluetooth.requestDevice({
        filters: [{ namePrefix: "FICHERO" }, { namePrefix: "D11s_" }],
        optionalServices: [SERVICE_UUID],
      });
    } catch {
      throw new Error("No device selected");
    }

    device.addEventListener("gattserverdisconnected", () => this.onLinkLost());

    const server = await device.gatt!.connect();
    const service = await server.getPrimaryService(SERVICE_UUID);
    this.writeChar = await service.getCharacteristic(WRITE_CHAR_UUID);

    const notifyChar = await service.getCharacteristic(NOTIFY_CHAR_UUID);
    await notifyChar.startNotifications();
    notifyChar.addEventListener("characteristicvaluechanged", (event: Event) => {
      const value = (event.target as BluetoothRemoteGATTCharacteristic).value;
      if (value) {
        this.dataHandler?.(new Uint8Array(value.buffer));
      }
    });

    this.device = device;

    return { deviceName: device.name };
  }

  async disconnect(): Promise<void> {
    // Nulling the device first makes the gattserverdisconnected event a no-op.
    const device = this.device;
    this.device = null;
    this.writeChar = null;
    device?.gatt?.disconnect();
  }

  async write(data: Uint8Array): Promise<void> {
    if (!this.writeChar) {
      throw new Error("Not connected");
    }

    await this.writeChar.writeValueWithoutResponse(data);
  }

  private onLinkLost(): void {
    if (this.device === null) {
      return;
    }

    this.device = null;
    this.writeChar = null;
    this.disconnectedHandler?.();
  }
}
