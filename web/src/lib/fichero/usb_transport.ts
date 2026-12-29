import { USB_CHUNK_DELAY_MS, USB_CHUNK_SIZE, USB_MAX_PACKET_SIZE, USB_PID, USB_READ_SIZE, USB_VID } from "./constants";
import type { PrinterTransport } from "./transport";
import type { ConnectionInfo, ConnectionType } from "./types";

/** Bulk pipes of the claimed printer interface. */
interface UsbPipe {
  configurationValue: number;
  interfaceNumber: number;
  alternate: number;
  outEndpoint: number;
  inEndpoint: number;
}

/**
 * USB pipe to the bulk endpoints of the D11s printer class interface.
 *
 * The device speaks the same byte stream as over Bluetooth, so commands and
 * replies are framed by the protocol itself: a reply simply arrives on the IN
 * endpoint whenever the firmware feels like answering.
 */
export class UsbTransport implements PrinterTransport {
  readonly type: ConnectionType = "usb";
  readonly chunkSize = USB_CHUNK_SIZE;
  readonly chunkDelayMs = USB_CHUNK_DELAY_MS;

  private device: USBDevice | null = null;
  private pipe: UsbPipe | null = null;
  private dataHandler: ((data: Uint8Array) => void) | null = null;
  private disconnectedHandler: (() => void) | null = null;

  static isSupported(): boolean {
    return typeof navigator !== "undefined" && "usb" in navigator;
  }

  /** Printers this origin may use without opening the device picker again. */
  static async getPairedDevices(): Promise<USBDevice[]> {
    if (!UsbTransport.isSupported()) {
      return [];
    }

    try {
      const devices = await navigator.usb.getDevices();
      return devices.filter((d) => d.vendorId === USB_VID && d.productId === USB_PID);
    } catch (e) {
      console.warn("WebUSB device list unavailable:", e);
      return [];
    }
  }

  onData(handler: (data: Uint8Array) => void): void {
    this.dataHandler = handler;
  }

  onDisconnected(handler: () => void): void {
    this.disconnectedHandler = handler;
  }

  async connect(): Promise<ConnectionInfo> {
    if (!UsbTransport.isSupported()) {
      throw new Error("WebUSB is not available in this browser");
    }

    const [paired] = await UsbTransport.getPairedDevices();

    let device: USBDevice;

    try {
      device =
        paired ??
        (await navigator.usb.requestDevice({ filters: [{ vendorId: USB_VID, productId: USB_PID }] }));
    } catch {
      throw new Error("No device selected");
    }

    try {
      await device.open();

      const pipe = this.findPipe(device);
      if (pipe === null) {
        throw new Error("The selected device has no bulk in/out endpoint pair");
      }

      if (device.configuration?.configurationValue !== pipe.configurationValue) {
        await device.selectConfiguration(pipe.configurationValue);
      }

      await device.claimInterface(pipe.interfaceNumber);

      if (this.selectedAlternate(device, pipe) !== pipe.alternate) {
        await device.selectAlternateInterface(pipe.interfaceNumber, pipe.alternate);
      }

      this.device = device;
      this.pipe = pipe;
      device.ondisconnect = this.onDeviceRemoved;
      this.readPump();

      return { deviceName: device.productName ?? device.serialNumber };
    } catch (e) {
      await device.close().catch(() => undefined);
      throw new Error(this.describeFailure(e));
    }
  }

  async disconnect(): Promise<void> {
    // Nulling first makes the read pump and the disconnect event stop.
    const device = this.device;
    const pipe = this.pipe;
    this.device = null;
    this.pipe = null;

    if (device === null) {
      return;
    }

    device.ondisconnect = null;

    try {
      if (pipe !== null) {
        await device.releaseInterface(pipe.interfaceNumber);
      }

      await device.close();
    } catch (e) {
      console.warn("USB cleanup failed:", e);
    }
  }

  async write(data: Uint8Array): Promise<void> {
    const device = this.device;
    const pipe = this.pipe;

    if (device === null || pipe === null) {
      throw new Error("Not connected");
    }

    await this.transferOut(device, pipe, data);

    // A bulk OUT transfer that lands exactly on a packet boundary is not self
    // terminating. Firmware 2.4.9 parsed the next command correctly with and
    // without it, but a zero length packet is what bulk OUT expects and it
    // costs one empty URB.
    if (data.byteLength % USB_MAX_PACKET_SIZE === 0) {
      await this.transferOut(device, pipe, new Uint8Array(0));
    }
  }

  private async transferOut(device: USBDevice, pipe: UsbPipe, data: Uint8Array): Promise<void> {
    const result = await device.transferOut(pipe.outEndpoint, data);

    if (result.status !== "ok") {
      throw new Error(`USB OUT transfer ${result.status} after ${result.bytesWritten} bytes`);
    }
  }

  /** Keeps one bulk IN transfer queued so replies land in the client buffer. */
  private async readPump(): Promise<void> {
    const device = this.device;
    const pipe = this.pipe;

    if (device === null || pipe === null) {
      return;
    }

    for (;;) {
      let result: USBInTransferResult;

      try {
        result = await device.transferIn(pipe.inEndpoint, USB_READ_SIZE);
      } catch {
        // Rejected once the interface is released or the device is unplugged.
        if (this.device === device) {
          this.handleDeviceRemoved();
        }

        return;
      }

      if (this.device !== device) {
        return;
      }

      if (result.data && result.data.byteLength > 0) {
        const { byteOffset, byteLength } = result.data;
        this.dataHandler?.(new Uint8Array(result.data.buffer, byteOffset, byteLength));
      } else if (result.status === "stall") {
        await device.clearHalt("in", pipe.inEndpoint).catch(() => undefined);
      }
    }
  }

  /** First bulk out + bulk in pair on any interface of any configuration. */
  private findPipe(device: USBDevice): UsbPipe | null {
    for (const configuration of device.configurations) {
      for (const iface of configuration.interfaces) {
        for (const alternate of iface.alternates) {
          const out = alternate.endpoints.find((e) => e.direction === "out" && e.type === "bulk");
          const inEndpoint = alternate.endpoints.find((e) => e.direction === "in" && e.type === "bulk");

          if (out && inEndpoint) {
            return {
              configurationValue: configuration.configurationValue,
              interfaceNumber: iface.interfaceNumber,
              alternate: alternate.alternate,
              outEndpoint: out.endpointNumber,
              inEndpoint: inEndpoint.endpointNumber,
            };
          }
        }
      }
    }

    return null;
  }

  private selectedAlternate(device: USBDevice, pipe: UsbPipe): number {
    const iface = device.configuration?.interfaces.find((i) => i.interfaceNumber === pipe.interfaceNumber);
    return iface?.alternate.alternate ?? -1;
  }

  private describeFailure(error: unknown): string {
    const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);

    return (
      `Could not use the printer over USB (${reason}). ` +
      "Close other apps that use it, check the printer is on, and on Windows make sure it uses the WinUSB driver."
    );
  }

  private readonly onDeviceRemoved = (): void => {
    this.handleDeviceRemoved();
  };

  private handleDeviceRemoved(): void {
    if (this.device === null) {
      return;
    }

    this.device = null;
    this.pipe = null;
    this.disconnectedHandler?.();
  }
}
