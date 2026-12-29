/** WebUSB declarations (Chromium only), subset of the WICG spec used by this app. */

type USBEndpointDirection = "in" | "out";
type USBEndpointType = "control" | "isochronous" | "bulk" | "interrupt";
type USBTransferStatus = "ok" | "stall" | "error";

interface USBEndpoint {
  endpointNumber: number;
  direction: USBEndpointDirection;
  type: USBEndpointType;
  packetSize: number;
}

interface USBAlternateInterface {
  alternate: number;
  interfaceNumber: number;
  interfaceClass: number;
  interfaceSubclass: number;
  interfaceProtocol: number;
  endpoints: USBEndpoint[];
}

interface USBInterface {
  interfaceNumber: number;
  /** Selected alternate setting. */
  alternate: USBAlternateInterface;
  alternates: USBAlternateInterface[];
}

interface USBConfiguration {
  configurationValue: number;
  configurationName?: string;
  interfaces: USBInterface[];
}

interface USBInTransferResult {
  data?: DataView;
  status: USBTransferStatus;
}

interface USBOutTransferResult {
  bytesWritten: number;
  status: USBTransferStatus;
}

/** Not an EventTarget: Blink fires connect/disconnect only through the handler attributes. */
interface USBDevice {
  readonly vendorId: number;
  readonly productId: number;
  readonly deviceVersion: number;
  readonly deviceClass: number;
  readonly deviceSubclass: number;
  readonly deviceProtocol: number;
  readonly manufacturerName?: string;
  readonly productName?: string;
  readonly serialNumber?: string;
  readonly opened: boolean;
  /** Active configuration, unset until open(). */
  configuration?: USBConfiguration;
  readonly configurations: USBConfiguration[];
  readonly interfaces: USBInterface[];
  readonly controlEndpoints: USBEndpoint[];

  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(configurationValue: number): Promise<void>;
  forget(): Promise<boolean>;
  claimInterface(interfaceNumber: number): Promise<void>;
  releaseInterface(interfaceNumber: number): Promise<void>;
  selectAlternateInterface(interfaceNumber: number, alternateSetting: number): Promise<void>;
  clearHalt(direction: USBEndpointDirection, endpointNumber: number): Promise<void>;
  transferIn(endpointNumber: number, length: number): Promise<USBInTransferResult>;
  transferOut(endpointNumber: number, data: ArrayBufferView | ArrayBuffer): Promise<USBOutTransferResult>;
  reset(): Promise<void>;

  onconnect: ((event: Event) => void) | null;
  ondisconnect: ((event: Event) => void) | null;
}

interface USBFilter {
  serialNumber?: string;
  vendorId?: number;
  productId?: number;
  classCode?: number;
  subclassCode?: number;
  protocolCode?: number;
  deviceClass?: number;
  deviceSubclass?: number;
  deviceProtocol?: number;
}

interface USBDeviceRequestOptions {
  filters: USBFilter[];
}

interface USB {
  /** Devices the user already handed to this origin. */
  getDevices(): Promise<USBDevice[]>;
  requestDevice(options: USBDeviceRequestOptions): Promise<USBDevice>;
}

interface Navigator {
  usb: USB;
}
