/**
 * Real WebUSB driver for Realtek RTL2832U + Rafael Micro R820T / R820T2 / R828D tuners.
 * Implements standard librtlsdr USB vendor control transfers (0x40 / 0xC0) so WebUSB
 * initializes baseband registers, I2C repeater, tuner RF PLL, sample rate, gain,
 * PPM correction, Bias-T GPIO, and USB FIFO buffers directly from the browser.
 */

export interface UsbEndpointLike {
  endpointNumber: number;
  direction: 'in' | 'out';
  type: 'bulk' | 'interrupt' | 'isochronous' | string;
}

export interface UsbInterfaceLike {
  interfaceNumber: number;
  alternate?: {
    endpoints?: UsbEndpointLike[];
  };
  alternates?: Array<{
    endpoints?: UsbEndpointLike[];
  }>;
}

export interface UsbDeviceLike {
  vendorId: number;
  productId: number;
  productName?: string;
  manufacturerName?: string;
  serialNumber?: string;
  opened: boolean;
  open: () => Promise<void>;
  close: () => Promise<void>;
  selectConfiguration: (configurationValue: number) => Promise<void>;
  claimInterface: (interfaceNumber: number) => Promise<void>;
  releaseInterface: (interfaceNumber: number) => Promise<void>;
  clearHalt?: (direction: 'in' | 'out', endpointNumber: number) => Promise<void>;
  configuration: {
    configurationValue: number;
    interfaces?: UsbInterfaceLike[];
  } | null;
  transferIn: (endpointNumber: number, length: number) => Promise<{data?: DataView; status: string}>;
  controlTransferOut: (
    setup: {
      requestType: 'vendor';
      recipient: 'device';
      request: number;
      value: number;
      index: number;
    },
    data?: BufferSource
  ) => Promise<{status: string}>;
  controlTransferIn?: (
    setup: {
      requestType: 'vendor';
      recipient: 'device';
      request: number;
      value: number;
      index: number;
    },
    length: number
  ) => Promise<{data?: DataView; status: string}>;
}

export function discoverUsbInterfaceAndEndpoint(dev: UsbDeviceLike): {
  interfaceNumber: number;
  bulkInEndpoint: number;
} {
  const interfaces = dev.configuration?.interfaces;
  if (interfaces && interfaces.length > 0) {
    for (const iface of interfaces) {
      const eps = iface.alternate?.endpoints ?? iface.alternates?.[0]?.endpoints ?? [];
      const bulkIn = eps.find((e) => e.direction === 'in' && e.type === 'bulk');
      if (bulkIn) {
        return {
          interfaceNumber: iface.interfaceNumber,
          bulkInEndpoint: bulkIn.endpointNumber,
        };
      }
    }
    return {
      interfaceNumber: interfaces[0].interfaceNumber ?? 0,
      bulkInEndpoint: 1,
    };
  }
  return {interfaceNumber: 0, bulkInEndpoint: 1};
}

const XTAL_FREQ = 28_800_000;
const R820T_IF_FREQ = 3_570_000;
const R820T_I2C_ADDR = 0x34;
const R828D_I2C_ADDR = 0x74;

// RTL2832U register blocks
const USBB = 1;
const SYSB = 2;
const IICB = 6;

// USB & SYS registers
const USB_SYSCTL = 0x2000;
const USB_EPA_CTL = 0x2148;
const USB_EPA_MAXPKT = 0x2158;
const DEMOD_CTL = 0x3000;
const GPO = 0x3001;
const GPOE = 0x3003;
const GPD = 0x3004;
const DEMOD_CTL_1 = 0x300b;

// Default FIR coefficients for RTL2832U 28.8 MHz baseband
const DEFAULT_FIR = [
  -54, -36, -41, -40, -32, -14, 14, 53,
  101, 156, 215, 273, 327, 372, 404, 421,
];

// R820T initial register table (0x05 .. 0x1f)
const R820T_INIT_REGS = new Uint8Array([
  0x83, 0x32, 0x75, 0xc0, 0x40, 0xd6, 0x6c, 0xf5, 0x63, 0x75,
  0x68, 0x6c, 0x83, 0x80, 0x00, 0x0f, 0x00, 0xc0, 0x30, 0x48,
  0xcc, 0x60, 0x00, 0x54, 0xae, 0x4a, 0xc0,
]);

// Rafael Micro gain tables (LNA + Mixer + VGA tenths of dB)
const R820T_LNA_GAIN_STEPS = [0, 9, 13, 40, 38, 13, 31, 22, 26, 31, 26, 14, 19, 5, 35, 13];
const R820T_MIX_GAIN_STEPS = [0, 5, 10, 10, 19, 9, 10, 25, 17, 10, 8, 16, 13, 6, 3, -8];

function bitReverse8(x: number): number {
  let out = 0;
  for (let i = 0; i < 8; i++) {
    out = (out << 1) | ((x >> i) & 1);
  }
  return out & 0xff;
}

export class Rtl2832uUsbDevice {
  private dev: UsbDeviceLike;
  private xtalFreq = XTAL_FREQ;
  private tunerAddr = R820T_I2C_ADDR;
  private tunerName = 'R820T/R820T2';
  private shadowRegs = new Uint8Array(R820T_INIT_REGS);
  private i2cRepeaterOpen = false;
  private lastTunedHz = 0;
  private lastSampleRateHz = 0;

  constructor(dev: UsbDeviceLike) {
    this.dev = dev;
  }

  public getTunerName(): string {
    return this.tunerName;
  }

  public getLastTunedHz(): number {
    return this.lastTunedHz;
  }

  public getLastSampleRateHz(): number {
    return this.lastSampleRateHz;
  }

  private async writeReg(block: number, addr: number, val: number, len: 1 | 2): Promise<void> {
    const data = new Uint8Array(len);
    if (len === 1) {
      data[0] = val & 0xff;
    } else {
      data[0] = (val >> 8) & 0xff;
      data[1] = val & 0xff;
    }
    await this.dev.controlTransferOut(
      {
        requestType: 'vendor',
        recipient: 'device',
        request: 0,
        value: addr & 0xffff,
        index: ((block & 0xff) << 8) | 0x10,
      },
      data
    );
  }

  private async readReg(block: number, addr: number, len: number): Promise<Uint8Array> {
    if (!this.dev.controlTransferIn) {
      return new Uint8Array(len);
    }
    const res = await this.dev.controlTransferIn(
      {
        requestType: 'vendor',
        recipient: 'device',
        request: 0,
        value: addr & 0xffff,
        index: (block & 0xff) << 8,
      },
      len
    );
    if (!res.data) return new Uint8Array(len);
    return new Uint8Array(res.data.buffer, res.data.byteOffset, res.data.byteLength);
  }

  private async demodReadReg(page: number, addr: number, len: number): Promise<Uint8Array> {
    if (!this.dev.controlTransferIn) {
      return new Uint8Array(len);
    }
    const res = await this.dev.controlTransferIn(
      {
        requestType: 'vendor',
        recipient: 'device',
        request: 0,
        value: ((addr & 0xff) << 8) | 0x20,
        index: page & 0x0f,
      },
      len
    );
    if (!res.data) return new Uint8Array(len);
    return new Uint8Array(res.data.buffer, res.data.byteOffset, res.data.byteLength);
  }

  private async demodWriteReg(page: number, addr: number, val: number, len: 1 | 2): Promise<void> {
    const data = new Uint8Array(len);
    if (len === 1) {
      data[0] = val & 0xff;
    } else {
      data[0] = (val >> 8) & 0xff;
      data[1] = val & 0xff;
    }
    await this.dev.controlTransferOut(
      {
        requestType: 'vendor',
        recipient: 'device',
        request: 0,
        value: ((addr & 0xff) << 8) | 0x20,
        index: 0x10 | (page & 0x0f),
      },
      data
    );
    // Read demod register page 0x0a, addr 0x01 after write (standard librtlsdr latch settle)
    await this.demodReadReg(0x0a, 0x01, 1).catch(() => {});
  }

  private async setI2cRepeater(enable: boolean): Promise<void> {
    if (this.i2cRepeaterOpen === enable) return;
    await this.demodWriteReg(1, 0x01, enable ? 0x18 : 0x10, 1);
    this.i2cRepeaterOpen = enable;
  }

  private async i2cWrite(addr: number, buf: Uint8Array): Promise<void> {
    const out = new Uint8Array(new ArrayBuffer(buf.byteLength));
    out.set(buf);
    await this.dev.controlTransferOut(
      {
        requestType: 'vendor',
        recipient: 'device',
        request: 0,
        value: addr & 0xff,
        index: (IICB << 8) | 0x10,
      },
      out
    );
  }

  private async i2cReadReg(addr: number, reg: number): Promise<number | null> {
    try {
      await this.i2cWrite(addr, new Uint8Array([reg & 0xff]));
      const res = await this.readReg(IICB, addr & 0xff, 1);
      if (res.length === 0) return null;
      return res[0];
    } catch {
      return null;
    }
  }

  private async r82xxWriteReg(reg: number, val: number): Promise<void> {
    const idx = reg - 0x05;
    if (idx >= 0 && idx < this.shadowRegs.length) {
      this.shadowRegs[idx] = val & 0xff;
    }
    await this.i2cWrite(this.tunerAddr, new Uint8Array([reg & 0xff, val & 0xff]));
  }

  private async r82xxWriteRegMask(reg: number, val: number, mask: number): Promise<void> {
    const idx = reg - 0x05;
    const prev = idx >= 0 && idx < this.shadowRegs.length ? this.shadowRegs[idx] : 0;
    const next = (prev & ~mask) | (val & mask);
    await this.r82xxWriteReg(reg, next);
  }

  private async initBaseband(): Promise<void> {
    await this.writeReg(USBB, USB_SYSCTL, 0x09, 1);
    await this.writeReg(USBB, USB_EPA_MAXPKT, 0x0002, 2);
    await this.writeReg(USBB, USB_EPA_CTL, 0x1002, 2);

    await this.writeReg(SYSB, DEMOD_CTL_1, 0x22, 1);
    await this.writeReg(SYSB, DEMOD_CTL, 0xe8, 1);

    await this.demodWriteReg(1, 0x01, 0x14, 1);
    await this.demodWriteReg(1, 0x01, 0x10, 1);

    await this.demodWriteReg(1, 0x15, 0x00, 1);
    await this.demodWriteReg(1, 0x16, 0x0000, 2);
    for (let i = 0; i < 6; i++) {
      await this.demodWriteReg(1, 0x16 + i, 0x00, 1);
    }

    for (let i = 0; i < DEFAULT_FIR.length; i++) {
      const coeff = DEFAULT_FIR[i];
      if (i < 8) {
        await this.demodWriteReg(1, 0x1c + i, coeff & 0xff, 1);
      } else if (i % 2 === 0) {
        const next = DEFAULT_FIR[i + 1];
        const b0 = coeff & 0xff;
        const b1 = ((coeff >> 8) & 0x0f) | ((next & 0x0f) << 4);
        const b2 = (next >> 4) & 0xff;
        const base = 0x1c + 8 + ((i - 8) / 2) * 3;
        await this.demodWriteReg(1, base, b0, 1);
        await this.demodWriteReg(1, base + 1, b1, 1);
        await this.demodWriteReg(1, base + 2, b2, 1);
      }
    }

    await this.demodWriteReg(0, 0x19, 0x05, 1);
    await this.demodWriteReg(1, 0x93, 0xf0, 1);
    await this.demodWriteReg(1, 0x94, 0x0f, 1);
    await this.demodWriteReg(1, 0x11, 0x00, 1);
    await this.demodWriteReg(1, 0x12, 0x00, 1);
    await this.demodWriteReg(1, 0x04, 0x00, 1);
    await this.demodWriteReg(1, 0x61, 0x60, 1);
    await this.demodWriteReg(0, 0x06, 0x80, 1);
    await this.demodWriteReg(1, 0xb1, 0x1b, 1);
    await this.demodWriteReg(0, 0x0d, 0x83, 1);
  }

  private async probeAndInitTuner(): Promise<void> {
    await this.setI2cRepeater(true);
    try {
      // Probe R820T/R820T2 (0x34) then R828D (0x74)
      const reg0 = await this.i2cReadReg(R820T_I2C_ADDR, 0x00);
      if (reg0 !== null && reg0 !== 0xff && reg0 !== 0x00) {
        this.tunerAddr = R820T_I2C_ADDR;
        this.tunerName = reg0 === 0x69 || reg0 === 0x96 || bitReverse8(reg0) === 0x69 ? 'R820T/R820T2' : 'R820T';
      } else {
        const reg0R828 = await this.i2cReadReg(R828D_I2C_ADDR, 0x00);
        if (reg0R828 !== null && reg0R828 !== 0xff && reg0R828 !== 0x00) {
          this.tunerAddr = R828D_I2C_ADDR;
          this.tunerName = 'R828D';
        } else {
          this.tunerAddr = R820T_I2C_ADDR;
          this.tunerName = 'R820T2 (genérico)';
        }
      }

      // Write full R820T initial register table (0x05 .. 0x1f); fallback to 0x74 if 0x34 NACKs
      this.shadowRegs = new Uint8Array(R820T_INIT_REGS);
      const bulk = new Uint8Array(1 + R820T_INIT_REGS.length);
      bulk[0] = 0x05;
      bulk.set(this.shadowRegs, 1);
      try {
        await this.i2cWrite(this.tunerAddr, bulk);
      } catch {
        const altAddr = this.tunerAddr === R820T_I2C_ADDR ? R828D_I2C_ADDR : R820T_I2C_ADDR;
        try {
          await this.i2cWrite(altAddr, bulk);
          this.tunerAddr = altAddr;
          this.tunerName = altAddr === R828D_I2C_ADDR ? 'R828D' : 'R820T2';
        } catch {
          this.tunerName = 'RTL2832U (I2C directo)';
        }
      }

      // Configure R820T IF demodulator frequency (3.57 MHz)
      await this.setIfFreq(R820T_IF_FREQ);
      // Disable RTL2832U test mode & enable IF AGC
      await this.demodWriteReg(1, 0xb1, 0x1a, 1);
    } finally {
      await this.setI2cRepeater(false).catch(() => {});
    }
  }

  private async setIfFreq(ifFreqHz: number): Promise<void> {
    const rtlXtal = this.xtalFreq;
    const ifFreq = -Math.round((ifFreqHz * (1 << 22)) / rtlXtal);
    await this.demodWriteReg(1, 0x19, (ifFreq >> 16) & 0x3f, 1);
    await this.demodWriteReg(1, 0x1a, (ifFreq >> 8) & 0xff, 1);
    await this.demodWriteReg(1, 0x1b, ifFreq & 0xff, 1);
  }

  public async initialize(options: {
    frequencyHz: number;
    sampleRateHz: number;
    agc: boolean;
    gainDb: number;
    ppmError: number;
    biasT: boolean;
  }): Promise<void> {
    await this.initBaseband();
    await this.probeAndInitTuner();
    await this.setFreqCorrection(options.ppmError);
    await this.setSampleRate(options.sampleRateHz);
    await this.setGain(options.agc, options.gainDb).catch(() => {});
    if (options.biasT) {
      await this.setBiasT(true).catch(() => {});
    }
    await this.setCenterFreq(options.frequencyHz).catch(() => {});
    await this.resetBuffer();
  }

  public async resetBuffer(): Promise<void> {
    await this.writeReg(USBB, USB_EPA_CTL, 0x0210, 2);
    await this.writeReg(USBB, USB_EPA_CTL, 0x0000, 2);
  }

  public async setSampleRate(rateHz: number): Promise<number> {
    const clamped = Math.max(225_001, Math.min(3_200_000, Math.round(rateHz)));
    const rsampRatio = Math.floor((this.xtalFreq * (1 << 22)) / clamped) & 0x0ffffffc;
    const realRate = Math.round((this.xtalFreq * (1 << 22)) / rsampRatio);

    await this.demodWriteReg(1, 0x9f, (rsampRatio >> 16) & 0xffff, 2);
    await this.demodWriteReg(1, 0xa1, rsampRatio & 0xffff, 2);
    await this.demodWriteReg(1, 0x01, 0x14, 1);
    await this.demodWriteReg(1, 0x01, 0x10, 1);

    this.lastSampleRateHz = realRate;
    return realRate;
  }

  public async setFreqCorrection(ppm: number): Promise<void> {
    const clamped = Math.max(-200, Math.min(200, Math.round(ppm)));
    const offset = -Math.round((clamped * (1 << 22)) / 1_000_000);
    await this.demodWriteReg(1, 0x3e, (offset >> 8) & 0x3f, 1);
    await this.demodWriteReg(1, 0x3f, offset & 0xff, 1);
  }

  public async setBiasT(enabled: boolean): Promise<void> {
    // GPIO0 (bit 0) controls Bias-T on RTL-SDR Blog V3/V4
    const curGpo = (await this.readReg(SYSB, GPO, 1))[0] ?? 0;
    const curGpoe = (await this.readReg(SYSB, GPOE, 1))[0] ?? 0;
    const curGpd = (await this.readReg(SYSB, GPD, 1))[0] ?? 0;

    await this.writeReg(SYSB, GPD, curGpd & ~0x01, 1);
    await this.writeReg(SYSB, GPOE, curGpoe | 0x01, 1);
    await this.writeReg(SYSB, GPO, enabled ? curGpo | 0x01 : curGpo & ~0x01, 1);
  }

  public async setGain(agc: boolean, gainDb: number): Promise<void> {
    await this.setI2cRepeater(true);
    try {
      if (agc) {
        // Automatic LNA + Mixer + modest fixed VGA (R820T librtlsdr auto mode)
        await this.r82xxWriteRegMask(0x05, 0x00, 0x10);
        await this.r82xxWriteRegMask(0x07, 0x10, 0x10);
        await this.r82xxWriteRegMask(0x0c, 0x0b, 0x9f);
      } else {
        const targetTenths = Math.max(0, Math.min(496, Math.round(gainDb * 10)));
        let total = 0;
        let lnaIdx = 0;
        let mixIdx = 0;

        for (let i = 1; i < R820T_LNA_GAIN_STEPS.length; i++) {
          if (total + R820T_LNA_GAIN_STEPS[i] <= targetTenths) {
            total += R820T_LNA_GAIN_STEPS[i];
            lnaIdx = i;
          }
          if (total + R820T_MIX_GAIN_STEPS[i] <= targetTenths) {
            total += R820T_MIX_GAIN_STEPS[i];
            mixIdx = i;
          }
        }
        const remTenths = Math.max(0, targetTenths - total);
        const vgaIdx = Math.max(0, Math.min(15, Math.round(remTenths / 26)));

        await this.r82xxWriteRegMask(0x05, 0x10, 0x10); // LNA manual
        await this.r82xxWriteRegMask(0x05, lnaIdx & 0x0f, 0x0f);
        await this.r82xxWriteRegMask(0x07, 0x00, 0x10); // Mixer manual
        await this.r82xxWriteRegMask(0x07, mixIdx & 0x0f, 0x0f);
        await this.r82xxWriteRegMask(0x0c, 0x00, 0x9f); // VGA manual
        await this.r82xxWriteRegMask(0x0c, vgaIdx & 0x0f, 0x0f);
      }
    } finally {
      await this.setI2cRepeater(false);
    }
  }

  public async setCenterFreq(freqHz: number): Promise<void> {
    const safeHz = Math.max(24_000_000, Math.min(1_766_000_000, Math.round(freqHz)));
    const loFreq = safeHz + R820T_IF_FREQ;

    await this.setI2cRepeater(true);
    try {
      // 1. Set MUX/tracking filter for UHF/TETRA band (300-600 MHz uses open_d/band settings)
      const bandLow = safeHz < 120_000_000;
      const bandMid = safeHz >= 120_000_000 && safeHz < 310_000_000;
      const tfVal = bandLow ? 0x08 : bandMid ? 0x02 : 0x00;
      await this.r82xxWriteRegMask(0x1a, tfVal, 0x0f);
      await this.r82xxWriteRegMask(0x1b, bandLow ? 0x80 : 0x00, 0xf0);

      // 2. Compute R820T PLL VCO divider & fractional-N SDM
      const vcoMin = 1_770_000_000;
      let mixDiv = 2;
      let divNum = 0;
      while (mixDiv <= 64) {
        if (loFreq * mixDiv >= vcoMin) break;
        mixDiv *= 2;
        divNum++;
      }

      const pllRef = this.xtalFreq;
      await this.r82xxWriteRegMask(0x10, (divNum << 5) & 0xe0, 0xe0);

      // Integer and 16-bit fractional Sigma-Delta Modulator (nint + sdm/65536)
      const vcoHz = loFreq * mixDiv;
      const nint = Math.floor(vcoHz / (2 * pllRef));
      const vcoFra = vcoHz - 2 * pllRef * nint;
      const sdm = Math.min(65535, Math.floor((65536 * vcoFra) / (2 * pllRef)));

      const ni = Math.max(0, Math.floor((nint - 13) / 4));
      const si = Math.max(0, nint - 4 * ni - 13);
      await this.r82xxWriteReg(0x14, (ni & 0x3f) | ((si & 0x03) << 6));
      await this.r82xxWriteRegMask(0x12, sdm === 0 ? 0x08 : 0x00, 0x08);
      await this.r82xxWriteReg(0x15, sdm & 0xff);
      await this.r82xxWriteReg(0x16, (sdm >> 8) & 0xff);

      // Trigger VCO calibration if lock check desired
      await this.r82xxWriteRegMask(0x12, 0x20, 0x20);
      await this.r82xxWriteRegMask(0x12, 0x00, 0x20);

      this.lastTunedHz = safeHz;
    } finally {
      await this.setI2cRepeater(false);
    }
  }
}
