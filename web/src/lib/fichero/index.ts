export { DOTS_PER_MM, FICHERO_CLIENT_DEFAULTS } from "./constants";

export {
  LabelType,
  SoundSettingsItemType,
  RequestCommandId,
  ResponseCommandId,
  printTaskNames,
} from "./types";

export type {
  ConnectionType,
  PrintDirection,
  PrinterInfo,
  PrinterModelMeta,
  HeartbeatData,
  RfidInfo,
  AvailableTransports,
  ConnectionInfo,
  EncodedImage,
  PrintProgressEvent,
  FirmwareProgressEvent,
  PrintTaskName,
  Packet,
} from "./types";

export { TypedEventEmitter } from "./emitter";
export { Utils } from "./utils";
export { ImageEncoder } from "./image_encoder";
export { AbstractPrintTask } from "./print_task";

export {
  FicheroClient,
  instantiateClient,
} from "./client";

export type { PrinterTransport } from "./transport";
