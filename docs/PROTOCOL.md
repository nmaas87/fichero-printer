# Fichero D11s (AiYin) - Protocol Reference

Reverse-engineered from decompiled Fichero APKs (com.lj.fichero v1.1.5 and
v1.1.23) and verified against hardware (D11s, firmware 2.4.6, and firmware
2.4.9 over both BLE and USB).

Device class hierarchy: D11s -> AiYinNormalDevice -> BaseNormalDevice -> BaseDevice
SDK: LuckPrinter SDK (com.luckprinter.sdk_new)
Manufacturer: Xiamen Print Future Technology Co., Ltd

## Hardware

- Printhead: 96 pixels wide (12 bytes/row)
- DPI: 203 (8 dots/mm)
- Battery: 18500 Li-Ion, 1200mAh
- Charging: USB-C, 5V 1A
- Connection: Classic Bluetooth SPP + BLE (4 UART services) + USB (printer class)
- SPP UUID: 00001101-0000-1000-8000-00805F9B34FB
- BT names: "FICHERO_XXXX", "D11s_"


## BLE Services (all do the same thing)

| Service UUID | Write Char | Notify Char |
|---|---|---|
| 000018f0-0000-1000-8000-00805f9b34fb | 2af1 | 2af0 |
| 0000ff00-0000-1000-8000-00805f9b34fb | ff02 | ff01 (+ ff03 notify) |
| e7810a71-73ae-499d-8c15-faa9aef0c3f2 | bef8d6c9... | bef8d6c9... (same, write+notify) |
| 49535343-fe7d-4ae5-8fa9-9fafd205e455 | 4953...9bb3 | 4953...9616 (+ aca3 write+notify) |


## USB

Verified on firmware 2.4.9. The D11s also enumerates as a USB device while
switched on. `lsusb`:

```
Bus 001 Device 005: ID 09c5:0200 Memory Corp. Printer
```

| Descriptor | Value |
|---|---|
| idVendor:idProduct | `09c5:0200` |
| Configuration | 1, 1 interface, bus powered |
| Interface | 0, alt 0, class 7 (printer) / subclass 1 / protocol 2 (bidirectional) |
| Endpoints | `0x01` bulk OUT, `0x81` bulk IN, `wMaxPacketSize` 64 |

The command stream is byte for byte the one used over Bluetooth:

```sh
printf "\x10\xFF\x20\xF0" > /dev/usb/lp0   # get model
cat /dev/usb/lp0                            # -> D11s
```

Nothing about the protocol changes, but two transfer level details do:

- Replies are unframed. Ask the IN endpoint for 64 bytes or more and the device
  answers with the short packet it happens to have.
- A bulk OUT transfer whose length is an exact multiple of `wMaxPacketSize` is
  not self terminating. This firmware parsed the following command correctly
  with and without a trailing zero length packet, so it is safe either way -
  the web app sends one anyway.

One 232 row label needs 9 OUT writes and 2830 bytes; the raster (header plus
2784 bytes) goes out as a single bulk transfer. Tuning the chunk size further
buys nothing: the fixed sleeps in the print sequence dominate the print time.

On Windows the printer gets the USB printer class driver (`usbprint.sys`) by
default, which user space cannot talk to directly - a WinUSB driver (installed
for example by Zadig, provider shows up as `libwdi`) is needed. On Linux the
interface is claimed by `usblp` as `/dev/usb/lp0`.

After plugging the cable in, the USB interface only appears once the power
button has been pressed. The printer still honours the auto shutdown timeout
over USB, and `10 FF 12 00 00` (shutdown 0 minutes) keeps it awake.

## Info Commands (verified on hardware)

| Bytes | Command | Response | Example |
|---|---|---|---|
| 10 FF 20 F0 | Get model | ASCII string | "D11s" |
| 10 FF 20 F1 | Get firmware version | ASCII string | "2.4.6" |
| 10 FF 20 F2 | Get serial number | ASCII string | |
| 10 FF 20 EF | Get boot version | ASCII string | "V1.00" |
| 10 FF 50 F1 | Get battery | 2 bytes: [status, percent] | 00 56 = 86% |
| 10 FF 40 | Get status | 1 byte bitmask (see below) | 00 = ready |
| 10 FF 11 | Get density | 3 bytes | 01 14 01 |
| 10 FF 13 | Get shutdown time | 2 bytes big-endian (minutes) | 00 14 = 20 min |
| 10 FF 70 | Get all info | Pipe-delimited ASCII | see below |


## Status Byte Bitmask (10 FF 40 response)

| Bit | Mask | Meaning |
|-----|------|---------|
| 0 | 0x01 | Currently printing |
| 1 | 0x02 | Cover open |
| 2 | 0x04 | Out of paper |
| 3 | 0x08 | Low battery |
| 4 | 0x10 | Overheated (alt) |
| 5 | 0x20 | Charging |
| 6 | 0x40 | Overheated |

0x00 = all clear, ready to print.


## All-Info Response (10 FF 70)

Pipe-delimited: BT_NAME|MAC_CLASSIC|MAC_BLE|FIRMWARE|SERIAL|BATTERY

Example:
FICHERO_XXXX|XX:XX:XX:XX:XX:XX|XX:XX:XX:XX:XX:XX|2.4.6|SERIAL|86


## Config Commands (verified on hardware)

| Bytes | Command | Parameters | Response |
|---|---|---|---|
| 10 FF 10 00 nn | Set density | 0=light, 1=medium, 2=thick | "OK" |
| 10 FF 84 nn | Set paper type | 0=gap/label, 1=black mark, 2=continuous | "OK" |
| 10 FF 12 HH LL | Set shutdown time | big-endian minutes | "OK" |
| 10 FF 04 | Factory reset | none | "OK" |
| 10 FF C0 nn | Set speed | speed value | 4 bytes (unclear) |


## Commands That Do NOT Work on D11s

| Bytes | Command | Notes |
|---|---|---|
| 10 FF 20 A0 | Get speed | No response |
| 10 FF B0 | Get time format | No response |
| 10 FF 15 LL HH | Set width | No response (fixed at 96) |
| 1F 70 01 nn | Set heating | No response |
| 1F 11 11 nn | Reverse feed | No response |


## Undocumented Commands (found by sweeping, firmware 2.4.9)

Swept `10 FF 00` .. `10 FF FF` and `10 FF 30 00` .. `10 FF 30 FF` over USB. The
commands below answer; every other value in those ranges stays silent. None of
them appears anywhere in the vendor SDK, and none of them has any visible
effect (see the Status LED section).

| Bytes | Response | Reading |
|---|---|---|
| 10 FF 01 | 12 bytes: `00 00 00 fb 00 00 01 c1 00 00 00 4f` | Three big endian counters; ignores a trailing payload byte, so it is a read |
| 10 FF 02 | 2 bytes: `00 57` .. `00 58` | Second byte drifts slowly upward between reads, so a counter or a temperature |
| 10 FF 85 | 1 byte: `00` | Reads back the paper type last set with `10 FF 84` |
| 10 FF B2 | "OK" | Payload 00/01/absent all answer "OK", nothing observable happens |
| 10 FF D0 | ASCII `5461934` + NUL | A counter, probably total printed dots or labels |
| 10 FF 30 11 nn | `FICHERO_5836` | Bluetooth name |
| 10 FF 30 12 nn | 12 bytes | Classic MAC then BLE MAC, as `10 FF 70` reports them |
| 10 FF 30 22 nn | "OK" | Ack for 00/01/02, no observable effect |

`10 FF 0B` (`OK` + 4 bytes) and `10 FF 0F` (`ff ff`) each answered once during a
sweep that had lost parser synchronisation and answered nothing on repeat, so
they are not counted here.

The firmware parser is not self resynchronising: a command whose parameter bytes
are missing swallows the following bytes, which is why a sweep that fires
`10 FF 00`, `10 FF 01`, `10 FF 02`, ... in sequence silently stops getting
replies. `10 FF 40` answers exactly `00` only while the parser is in step, so
re-send it until it does before each probe.


## Status LED

One LED, driven entirely by firmware: slow green blink while idle, solid amber
while printing. There is no command to disable or change it. Checked on
firmware 2.4.9 over USB:

- The LuckPrinter SDK inside the current Fichero app (com.lj.fichero v1.1.23)
  contains no LED, light or indicator command at all, not even one for a model
  this app does not drive, and the app carries no such setting string either.
- Every command the printer answers that the SDK never sends (table above) was
  re-sent in 5 second steps, with 00/01/02 payload variants, while the LED was
  watched: no change, and density, shutdown time, status and battery read back
  unchanged afterwards.
- The settings that plausibly gate it do not: shutdown time is already
  `00 00` (never sleeps) while the LED blinks, and claiming the USB interface
  and talking to the printer does not stop the blink either.
- `10 FF 30 27 nn` (set printer mode) is the only "mode" setter in the SDK; the
  app never calls it and the D11s does not answer it.

Changing it means changing firmware. The update path is write only
(`10 FF E0 AA AA`, then `10 FF FF nn`, then `1B 10` framed chunks: type 2
query, 3 erase, 4 data, 6 verify, 7 reboot), there is no read back, and no
D11s firmware image is published, so a dump would have to come off the
YC3121-D MCU itself.


## Vendor SDK Command Surface (com.lj.fichero v1.1.23)

Everything the official app can put on the wire, from `BaseNormalDevice`,
`AiYinNormalDevice` and `D11s` (`D11s` itself only overrides `getPrintWidth()`
= 96; `AiYinNormalDevice` sets `endLineDot` = 64):

| Bytes | SDK method |
|---|---|
| 10 FF FE 01 / 10 FF FE 45 | enablePrinterLuck / stopPrintJobLuck (AiYin; the base class uses `10 FF F1 03` and `10 FF F1 45`) |
| 10 FF 04 | setRecoveryLuck (factory reset) |
| 10 FF 10 00 nn | setDensityLuck |
| 10 FF 11 / 10 FF 13 | getDensityLuck / getShutTimeLuck |
| 10 FF 12 HH LL | setShutTimeLuck |
| 10 FF 15 LL HH | printerSetWidth |
| 10 FF 20 F0 / F1 / F2 / EF / A0 | model / firmware / serial / boot version / speed |
| 10 FF 30 27 nn | setPrinterMode, never called by the app |
| 10 FF 40 | printerStatusLuck |
| 10 FF 50 F1 | getBatteryLuck |
| 10 FF 53 4A nn + time bytes | setTimeFormat (`10 FF B0` is its read) |
| 10 FF 70 | printerInfoLuck |
| 10 FF 84 nn | setLabelPaper (0 label, 1 black mark, 2 continuous) |
| 10 FF C0 nn | setSpeedLuck |
| 10 FF E0 AA AA, 10 FF FF nn | firmware update entry and handshake |
| 1D 0C | printerPositionLuck (form feed) |
| 1B 4A nn | printLineDotsLuck (AiYin feeds `endLineDot` = 64 dots) |
| 1B BB CC / AA / BB | setMarkPrintFirst / NotLast / Last (Lujiang batches) |
| 1F 70 01 nn | setHeatingLevel |
| 1F 11 nn / 1F 11 10 nn / 1F 11 11 nn | adjustPositionAuto and its variants (`1F 11 11 nn` is printReverseLineDotsLuck); the app never calls any of them |
| 1F 80 0 / 1F 80 4 / 1F 80 6, 1F 80 a b | setPaperType (base class) |

No sound command exists either: `setSoundEnabled` in this repository's
abstraction layer has no counterpart in the SDK.


## Print Sequence (AiYin D11s)

This is the exact sequence used by the Fichero app, confirmed working:

```
1. 10 FF 10 00 nn              Set density
2. 10 FF 84 00                  Set paper type (gap/label)
3. 00 00 00 00 00 00 00 00      Wake up (12 null bytes)
   00 00 00 00
4. 10 FF FE 01                  Enable printer (AiYin-specific)
5. 1D 76 30 00 0C 00 yL yH     Raster image header (GS v 0)
   [pixel data...]              1-bit bitmap, MSB first
6. 1D 0C                        Form feed / position next label
7. 10 FF FE 45                  Stop print (AiYin-specific)
                                 -> wait for 0xAA or "OK" (60s timeout)
```

IMPORTANT: The enable/stop commands are device-class specific.
- AiYin (D11s, D12): 10 FF FE 01 / 10 FF FE 45
- Base/Lujiang (L13, etc): 10 FF F1 03 / 10 FF F1 45
Using the wrong ones = printer accepts data silently but never prints.


## Raster Image Format

Header: 1D 76 30 mm xL xH yL yH

| Byte | Meaning |
|------|---------|
| 1D 76 30 | GS v 0 (ESC/POS raster command) |
| mm | Mode: 0=normal, 1=double-width, 2=double-height, 3=both |
| xL xH | Width in bytes, little-endian. D11s: 0C 00 (12 bytes = 96 px) |
| yL yH | Height in rows, little-endian. 30mm label: F0 00 (240 rows) |

Pixel data follows immediately. Each byte encodes 8 pixels, MSB = leftmost.
1 = black (heater on), 0 = white. Total data = xL * yL bytes.


## Error Response Format

When printer returns FF nn, the second byte is a bitmask:

| Bit | Meaning |
|-----|---------|
| 0 | Overheated |
| 1 | Cover open |
| 2 | Out of paper |
| 3 | Low battery |


## Feed Commands (verified)

| Bytes | Command |
|---|---|
| 1D 0C | Form feed - advance to next label |
| 1B 4A nn | Feed forward by nn dots |
| 10 0C | Form feed (alt, returns "OK") |

Which one is correct depends on the model: the Temblast tool picks per model id -
`10 0C` for model 0x270f, `1D 0C` for model 0, and no feed at all for model 2.
The D11s takes `1D 0C`.


## Label Placement (measured, firmware 2.4.9, 30x14 mm gapped refills)

A form feed does not put the head at the label edge: it leaves it D dots inside
the label, so raster row 0 prints at label row D and the printed band covers
label rows [D, D + rows).

| Situation | D |
|---|---|
| before the adjust pair | 16 dots = 2.0 mm |
| after `1F 11 51` then `1F 11 50` | 12 dots = 1.5 mm |

- `1F 11 51` / `1F 11 50` (adjustPositionAuto start/end) never answer. They do
  act: bracketing a batch with them moved the band 0.5 mm toward the label
  start, and the new position stayed for every later print without resending.
- `1F 11 00` and `1F 11 06` answer nothing and change nothing, so `1F 11 nn` is
  not a dot offset - only the 0x51/0x50 pair does anything.
- A 30 mm refill prints to about 29 mm: with the head 12 dots in, a canvas that
  reaches label row 240 already has its last ~1 mm past the printable end.
- Across the paper the head covers 96 dots = 12 mm and stands centred on it: a
  full-width band on 14 mm refills leaves ~1 mm white on each long edge. A
  canvas wider than the head is therefore encoded from its middle 96 dots.

Centring therefore needs the canvas to sit inside the printable band. Two ways:

- Shrink the canvas to `label - 2D` and centre the design inside it. That is
  what the Temblast tool does: `/v` reports `Image: 224 x 96 px` for a 30 mm
  label, i.e. it assumes D = 16 dots.
- Keep the canvas at the label length and shift the raster toward the gap,
  dropping leading rows and blank padding the tail. That is what the web app
  does; its default is 16 dots, the value measured to centre a 240-row canvas
  on these refills, and the print preview has a "Start offset" field for other
  media. The leading dots of a design that fall before the head position cannot
  be printed either way.


## Batch Printing

For multiple copies, repeat steps 2-7 for each copy.
Lujiang devices use batch markers (not tested on D11s):
- 1B BB CC = first label in batch
- 1B BB AA = not-last label
- 1B BB BB = last label


## Firmware Update Protocol (AiYin, from APK - NOT TESTED)

1. 10 FF E0 AA AA - enter update mode
2. sleep 1000ms
3. 10 FF FF [random] - handshake
4. 1B 10 framed packets with 256-byte chunks
5. Packet format: 1B 10 [len_hi] [len_lo] 00 00 [type] [0] [0] [0] [data_len_hi] [data_len_lo] [data...] [checksum]
6. Types: 2=query, 3=prepare erase, 4=send data, 6=verify, 7=reboot


## Other Device Types in SDK

The LuckPrinter SDK supports 159+ printer models across 4 manufacturers:
- AiYin: D11s, D12, A10, A40a, Fichero6181
- Lujiang: LuckP series, DP series, L12, L13
- YinXiang: same protocol as Lujiang
- Hanyin: AL200

Fichero-branded printers:
- FICHERO_5836 -> D11s (AiYin)
- FICHERO_6181 -> Fichero6181 (AiYin A4)
- Fichero 3561 -> DP_D1 (Lujiang)
- Fichero 4575 -> DP_D1H (Lujiang)
- Fichero 4437 -> DP_L81H (Lujiang)

## How this was reverse-engineered

1. BLE enumeration with bleak to find services and characteristics
2. Pulled the Fichero APK from an Android phone via ADB
3. Decompiled with jadx, found the LuckPrinter SDK
4. Traced the device class hierarchy: D11s -> AiYinNormalDevice -> BaseNormalDevice
5. Found the AiYin-specific enable/stop commands that were different from the base class
6. Tested every discovered command against the actual hardware and documented which ones work
7. Re-decompiled com.lj.fichero v1.1.23 with jadx and enumerated every byte array the SDK can send
8. Swept `10 FF 00` .. `10 FF FF` and `10 FF 30 00` .. `10 FF 30 FF` over WinUSB from Node, with a
   `10 FF 40` canary re-sent until it answers to keep the firmware parser in step
