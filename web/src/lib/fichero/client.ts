import { CMD } from "./constants";
import { TypedEventEmitter } from "./emitter";
import { createTransport, type PrinterTransport } from "./transport";
import { Utils } from "./utils";
import { FicheroPrintTask } from "./print_task";
import type {
  ConnectionInfo,
  ConnectionType,
  HeartbeatData,
  PrinterInfo,
  PrinterModelMeta,
  PrintProgressEvent,
  FirmwareProgressEvent,
  RfidInfo,
  Packet,
  LabelType,
  PrintTaskName,
} from "./types";

interface ClientEventMap {
  connect: { info: ConnectionInfo };
  disconnect: void;
  printerinfofetched: { info: PrinterInfo };
  heartbeat: { data: HeartbeatData };
  heartbeatfailed: { failedAttempts: number };
  printprogress: PrintProgressEvent;
  firmwareprogress: FirmwareProgressEvent;
  packetsent: { packet: Packet };
  packetreceived: { packet: Packet };
}

function makePacket(data: readonly number[] | number[] | Uint8Array): Packet {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const cmd = bytes.length >= 2 ? (bytes[0] << 8) | bytes[1] : bytes[0] ?? 0;
  return {
    command: cmd,
    toBytes: () => bytes,
  };
}

export class FicheroClient extends TypedEventEmitter<ClientEventMap> {
  /** Transport is only kept while connected, it is rebuilt on every connect. */
  private transport: PrinterTransport | null = null;
  private rxBuf: number[] = [];
  private rxResolve: (() => void) | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  private heartbeatFailCount = 0;
  private packetIntervalMs = 20;
  private info: PrinterInfo = {};

  readonly type: ConnectionType;

  constructor(type: ConnectionType) {
    super();
    this.type = type;
  }

  readonly abstraction = {
    newPrintTask: (
      _name: PrintTaskName,
      opts: {
        totalPages: number;
        density: number;
        speed: number;
        labelType: LabelType;
        statusPollIntervalMs: number;
        statusTimeoutMs: number;
      },
    ) => {
      return new FicheroPrintTask(
        opts,
        (data, wait, timeout) => this.sendCommand(data, wait, timeout),
        (data) => this.sendChunked(data),
        (e) => this.emit("printprogress", e),
      );
    },

    printEnd: async () => {
      // No-op for D11s - stop is handled per-copy in print task
    },

    printerReset: async () => {
      await this.sendCommand(CMD.factoryReset, true);
    },

    rfidInfo: async (): Promise<RfidInfo> => {
      return {};
    },

    rfidInfo2: async (): Promise<RfidInfo> => {
      return {};
    },

    setSoundEnabled: async (_type: number, _enabled: boolean) => {
      // Not supported on D11s
    },

    firmwareUpgrade: async (_data: Uint8Array, _version: string) => {
      throw new Error("Firmware upgrade not implemented");
    },
  };

  async connect(): Promise<void> {
    const transport = createTransport(this.type);
    transport.onData((data) => this.onData(data));
    transport.onDisconnected(() => this.onDisconnected());

    const info = await transport.connect();
    this.transport = transport;

    this.emit("connect", { info });

    await this.fetchPrinterInfo();
    this.startHeartbeat();
  }

  disconnect(): void {
    this.stopHeartbeat();

    const transport = this.transport;
    this.onDisconnected();
    transport?.disconnect().catch((e) => console.warn("Transport cleanup failed:", e));
  }

  private onDisconnected(): void {
    this.stopHeartbeat();
    this.transport = null;
    this.rxBuf = [];
    this.info = {};
    this.emit("disconnect", undefined as unknown as void);
  }

  private onData(data: Uint8Array): void {
    this.rxBuf.push(...data);

    if (this.rxResolve) {
      this.rxResolve();
      this.rxResolve = null;
    }
  }

  private waitForData(timeout = 2000): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.rxResolve = null;
        resolve();
      }, timeout);

      this.rxResolve = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  async sendCommand(
    data: readonly number[] | number[] | Uint8Array,
    wait = false,
    timeout = 2000,
  ): Promise<Uint8Array> {
    const transport = this.transport;
    if (!transport) throw new Error("Not connected");

    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);

    this.emit("packetsent", { packet: makePacket(bytes) });

    if (wait) {
      this.rxBuf = [];
    }

    await transport.write(bytes);

    if (wait) {
      await this.waitForData(timeout);
      await Utils.sleep(50);
    }

    const response = new Uint8Array(this.rxBuf);

    if (wait && response.length > 0) {
      this.emit("packetreceived", { packet: makePacket(response) });
    }

    return response;
  }

  async sendChunked(data: Uint8Array): Promise<void> {
    const transport = this.transport;
    if (!transport) throw new Error("Not connected");

    for (let i = 0; i < data.length; i += transport.chunkSize) {
      const chunk = data.slice(i, i + transport.chunkSize);
      await transport.write(chunk);
      await Utils.sleep(transport.chunkDelayMs);
    }
  }

  private decodeResponse(buf: number[] | Uint8Array): string {
    return new TextDecoder().decode(new Uint8Array(buf)).trim();
  }

  async fetchPrinterInfo(): Promise<void> {
    const info: PrinterInfo = {};

    let r = await this.sendCommand(CMD.getModel, true);
    info.modelId = this.decodeResponse(r);

    r = await this.sendCommand(CMD.getFirmware, true);
    info.firmware = this.decodeResponse(r);

    r = await this.sendCommand(CMD.getSerial, true);
    info.serial = this.decodeResponse(r);

    r = await this.sendCommand(CMD.getBattery, true);
    if (r.length >= 2) {
      info.battery = r[r.length - 1];
      info.charging = r[r.length - 2] !== 0;
    }

    r = await this.sendCommand(CMD.getStatus, true);
    if (r.length > 0) {
      const sb = r[r.length - 1];
      info.status = this.parseStatusByte(sb);
    }

    this.info = info;
    this.emit("printerinfofetched", { info });
  }

  private parseStatusByte(byte: number): string {
    const flags: string[] = [];
    if (byte & 0x01) flags.push("printing");
    if (byte & 0x02) flags.push("cover open");
    if (byte & 0x04) flags.push("no paper");
    if (byte & 0x08) flags.push("low battery");
    if (byte & 0x10 || byte & 0x40) flags.push("overheated");
    if (byte & 0x20) flags.push("charging");
    return flags.length ? flags.join(", ") : "ready";
  }

  getModelMetadata(): PrinterModelMeta {
    return {
      model: this.info.modelId ?? "D11s",
      printheadPixels: 96,
      printDirection: "left" as const,
      densityMin: 0,
      densityMax: 2,
      densityDefault: 2,
      paperTypes: [1, 2, 3], // LabelType values
      // Measured on firmware 2.4.9 with 30x14 mm refills: the head stands 16
      // dots past the gap before the adjustPosition pair below and 12 dots
      // after it, and 16 is what centres a label-length canvas, because the
      // printable part of a 30 mm refill stops about 1 mm short of its end.
      startOffsetDots: 16,
    };
  }

  getPrintTaskType(): PrintTaskName {
    return "B1";
  }

  setPacketInterval(ms: number): void {
    this.packetIntervalMs = ms;
  }

  startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatFailCount = 0;

    this.heartbeatTimer = setInterval(async () => {
      try {
        const r = await this.sendCommand(CMD.getBattery, true);
        if (r.length >= 2) {
          const data: HeartbeatData = {
            chargeLevel: r[r.length - 1],
            charging: r[r.length - 2] !== 0,
          };
          this.heartbeatFailCount = 0;
          this.emit("heartbeat", { data });
        }
      } catch {
        this.heartbeatFailCount++;
        this.emit("heartbeatfailed", { failedAttempts: this.heartbeatFailCount });
      }
    }, 5000);
  }

  stopHeartbeat(): void {
    if (this.heartbeatTimer !== undefined) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }
  }
}

export function instantiateClient(type: ConnectionType): FicheroClient {
  return new FicheroClient(type);
}
