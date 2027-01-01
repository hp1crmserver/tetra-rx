import {AudioOutputCategory, AudioOutputDevice} from '../types/tetra';

type SinkableAudioElement = HTMLAudioElement & {
  setSinkId?: (sinkId: string) => Promise<void>;
  sinkId?: string;
};

type SinkableAudioContext = AudioContext & {
  setSinkId?: (sinkId: string) => Promise<void>;
  sinkId?: string;
};

type MediaDevicesWithSelectOutput = MediaDevices & {
  selectAudioOutput?: (options?: {deviceId?: string}) => Promise<MediaDeviceInfo>;
};

export type AudioRoutingMethod = 'element_setSinkId' | 'context_setSinkId' | 'system_default';

export interface AudioStreamTelemetry {
  packetsReceived: number;
  lastPacketAt: number | null;
  sampleRate: number;
  active: boolean;
}

const VIRTUAL_KEYWORDS = [
  'vb-audio',
  'vb-cable',
  'cable input',
  'cable output',
  'cable-',
  'voicemeeter',
  'virtual',
  'vac ',
  'obs ',
  'sonar',
  'steelseries',
  'blackhole',
  'soundflower',
  'stereo mix',
  'mezcla estéreo',
  'mezcla estereo',
  'what u hear',
  'wave link',
  'elgato',
  'ndi',
  'dante',
  'asio',
  'nvidia broadcast',
  'rtx voice',
  'krisp',
  'fxsound',
  'nahimic',
  'equalizer',
  'camo',
  'scream',
  'vbmatrix',
  'hi-fi cable',
  'aux input',
  'vaio',
  'line 1',
  'line 2',
  'loopback',
];

const BLUETOOTH_KEYWORDS = [
  'bluetooth',
  'hands-free',
  'handset',
  'airpods',
  'buds',
  'bose',
  'sony wh',
  'sony wf',
  'jabra',
  'wireless',
  'inalámbric',
  'inalambric',
  'bt ',
];

const HDMI_KEYWORDS = [
  'hdmi',
  'displayport',
  'dp ',
  'nvidia high definition',
  'amd high definition',
  'intel(r) display',
  'intel display',
  'monitor',
  'tv ',
];

const USB_KEYWORDS = [
  'usb',
  'dac',
  'focusrite',
  'scarlett',
  'behringer',
  'presonus',
  'motu',
  'yeti',
  'hyperx',
  'logitech',
  'razer',
  'corsair',
  'plantronics',
  'poly ',
  'jbl ',
  'sennheiser',
  'headset',
];

export function classifyOutputDevice(label: string, deviceId: string): AudioOutputCategory {
  if (deviceId === 'default') return 'default';
  if (deviceId === 'communications') return 'communications';
  const low = (label || '').toLowerCase();
  if (VIRTUAL_KEYWORDS.some((kw) => low.includes(kw))) return 'virtual';
  if (BLUETOOTH_KEYWORDS.some((kw) => low.includes(kw))) return 'bluetooth';
  if (HDMI_KEYWORDS.some((kw) => low.includes(kw))) return 'hdmi';
  if (USB_KEYWORDS.some((kw) => low.includes(kw))) return 'usb';
  return 'physical';
}

export function getAudioCategoryLabel(cat?: AudioOutputCategory): string {
  switch (cat) {
    case 'default':
      return 'Predeterminada SO';
    case 'communications':
      return 'Comunicaciones';
    case 'virtual':
      return 'Virtual';
    case 'bluetooth':
      return 'Bluetooth';
    case 'hdmi':
      return 'HDMI / DP';
    case 'usb':
      return 'USB';
    default:
      return 'Física';
  }
}

class TetraAudioEngine {
  private ctx: SinkableAudioContext | null = null;
  private masterGain: GainNode | null = null;
  private decodedGain: GainNode | null = null;
  private decodedHighpass: BiquadFilterNode | null = null;
  private decodedLowpass: BiquadFilterNode | null = null;
  private analyser: AnalyserNode | null = null;
  private destStreamNode: MediaStreamAudioDestinationNode | null = null;
  private sinkAudioEl: SinkableAudioElement | null = null;
  private levelData: Uint8Array<ArrayBuffer> | null = null;
  private inputSource: MediaStreamAudioSourceNode | null = null;
  private inputFilterChain: AudioNode[] = [];
  private nextPcmTime = 0;
  private currentSinkId = 'default';
  private routingMethod: AudioRoutingMethod = 'system_default';
  private volume = 0.5;
  private muted = false;
  private decodedAudioEnabled = true;
  private emergencyInterval: number | null = null;
  private packetsReceived = 0;
  private lastPacketAt: number | null = null;
  private lastSampleRate = 8000;

  private getMediaDevices(): MediaDevicesWithSelectOutput | null {
    try {
      if (typeof navigator === 'undefined') return null;
      return (navigator.mediaDevices as MediaDevicesWithSelectOutput) ?? null;
    } catch {
      return null;
    }
  }

  public supportsSinkSelection(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      const hasMediaSink =
        typeof HTMLMediaElement !== 'undefined' &&
        Boolean(HTMLMediaElement.prototype) &&
        typeof (HTMLMediaElement.prototype as unknown as SinkableAudioElement).setSinkId === 'function';
      const hasCtxSink =
        typeof AudioContext !== 'undefined' &&
        Boolean(AudioContext.prototype) &&
        'setSinkId' in AudioContext.prototype;
      return hasMediaSink || hasCtxSink;
    } catch {
      return false;
    }
  }

  public supportsNativeOutputPicker(): boolean {
    const md = this.getMediaDevices();
    return typeof md?.selectAudioOutput === 'function';
  }

  public getRoutingMethod(): AudioRoutingMethod {
    return this.routingMethod;
  }

  public getCurrentSinkId(): string {
    return this.currentSinkId;
  }

  /**
   * Enumerates ALL physical and virtual audio output devices exposed by the OS/browser
   * (Windows Realtek, USB, HDMI/DP, Bluetooth, VB-Audio Virtual Cable, Voicemeeter, Stereo Mix, etc.).
   * Deduplicates only exact duplicate deviceIds so distinct virtual cables are always preserved.
   */
  public async enumerateOutputDevices(): Promise<{
    devices: AudioOutputDevice[];
    labelsHidden: boolean;
    supported: boolean;
    physicalCount: number;
    virtualCount: number;
  }> {
    const md = this.getMediaDevices();
    const supported = this.supportsSinkSelection();
    if (!md?.enumerateDevices) {
      return {
        devices: [
          {
            deviceId: 'default',
            label: 'Salida predeterminada del sistema',
            isDefault: true,
            category: 'default',
          },
        ],
        labelsHidden: false,
        supported: false,
        physicalCount: 0,
        virtualCount: 0,
      };
    }

    try {
      const all = await md.enumerateDevices();
      const rawOutputs = all.filter((d) => d.kind === 'audiooutput');
      const seen = new Set<string>();
      const mapped: AudioOutputDevice[] = [];
      let hiddenCount = 0;

      for (let i = 0; i < rawOutputs.length; i++) {
        const d = rawOutputs[i];
        const id = d.deviceId || `output-${i}`;
        if (seen.has(id)) continue;
        seen.add(id);

        if (!d.label) hiddenCount++;
        const label =
          d.label ||
          (id === 'default'
            ? 'Salida predeterminada del sistema'
            : id === 'communications'
              ? 'Dispositivo predeterminado de comunicaciones'
              : `Salida de audio ${mapped.length + 1}`);

        const category = classifyOutputDevice(d.label || label, id);
        mapped.push({
          deviceId: id,
          label,
          isDefault: id === 'default' || mapped.length === 0,
          category,
          groupId: d.groupId || undefined,
        });
      }

      if (mapped.length === 0) {
        mapped.push({
          deviceId: 'default',
          label: 'Salida predeterminada del navegador',
          isDefault: true,
          category: 'default',
        });
      }

      const labelsHidden = rawOutputs.length > 0 && hiddenCount === rawOutputs.length;
      const virtualCount = mapped.filter((d) => d.category === 'virtual').length;
      const physicalCount = mapped.filter(
        (d) =>
          d.category === 'physical' ||
          d.category === 'usb' ||
          d.category === 'bluetooth' ||
          d.category === 'hdmi'
      ).length;

      return {
        devices: mapped,
        labelsHidden,
        supported,
        physicalCount,
        virtualCount,
      };
    } catch {
      return {
        devices: [
          {
            deviceId: 'default',
            label: 'Salida predeterminada del navegador',
            isDefault: true,
            category: 'default',
          },
        ],
        labelsHidden: false,
        supported: false,
        physicalCount: 0,
        virtualCount: 0,
      };
    }
  }

  /**
   * Opens the browser's native Audio Output Device picker (Chrome/Edge 110+ on Windows)
   * which lists physical & virtual outputs without requesting microphone access.
   */
  public async pickOutputDeviceNative(): Promise<AudioOutputDevice | null> {
    const md = this.getMediaDevices();
    if (!md?.selectAudioOutput) return null;
    try {
      const info = await md.selectAudioOutput();
      const id = info.deviceId || 'default';
      const label = info.label || 'Salida seleccionada del sistema';
      return {
        deviceId: id,
        label,
        isDefault: id === 'default',
        category: classifyOutputDevice(label, id),
        groupId: info.groupId || undefined,
      };
    } catch {
      return null;
    }
  }

  /**
   * Requests temporary audio permission to unlock full Windows device labels
   * (Realtek, USB headsets, Bluetooth, VB-Audio Virtual Cable, Voicemeeter, etc.)
   * and immediately stops the capture tracks.
   */
  public async requestDeviceLabelsPermission(): Promise<boolean> {
    const md = this.getMediaDevices();
    if (!md?.getUserMedia) {
      return false;
    }
    try {
      const stream = await md.getUserMedia({audio: true});
      stream.getTracks().forEach((track) => track.stop());
      return true;
    } catch {
      return false;
    }
  }

  private ensureSinkElement(): SinkableAudioElement | null {
    if (typeof document === 'undefined') return null;
    if (!this.sinkAudioEl) {
      const el = document.createElement('audio') as SinkableAudioElement;
      el.autoplay = true;
      el.setAttribute('aria-hidden', 'true');
      el.style.display = 'none';
      // Appending to document.body guarantees Windows Chromium honors setSinkId routing reliably
      if (document.body) {
        document.body.appendChild(el);
      }
      this.sinkAudioEl = el;
    }
    return this.sinkAudioEl;
  }

  private ensureContext(): SinkableAudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx() as SinkableAudioContext;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;

      this.decodedGain = this.ctx.createGain();
      this.decodedGain.gain.value = this.decodedAudioEnabled ? 1 : 0;

      // Clean TETRA voice bandpass chain (280 Hz - 3400 Hz) removing DC thumps and high-freq aliasing
      this.decodedHighpass = this.ctx.createBiquadFilter();
      this.decodedHighpass.type = 'highpass';
      this.decodedHighpass.frequency.value = 280;

      this.decodedLowpass = this.ctx.createBiquadFilter();
      this.decodedLowpass.type = 'lowpass';
      this.decodedLowpass.frequency.value = 3400;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.levelData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

      this.decodedHighpass.connect(this.decodedLowpass);
      this.decodedLowpass.connect(this.decodedGain);
      this.decodedGain.connect(this.masterGain);
      this.masterGain.connect(this.analyser);

      // Route ALL audio through MediaStreamAudioDestinationNode + DOM-attached <audio> for reliable setSinkId
      const probe = this.ensureSinkElement();
      if (
        probe &&
        typeof probe.setSinkId === 'function' &&
        typeof this.ctx.createMediaStreamDestination === 'function'
      ) {
        this.destStreamNode = this.ctx.createMediaStreamDestination();
        this.analyser.connect(this.destStreamNode);
        probe.srcObject = this.destStreamNode.stream;
        this.routingMethod = 'element_setSinkId';
        if (this.currentSinkId && this.currentSinkId !== 'default') {
          probe.setSinkId(this.currentSinkId).catch(() => {
            this.currentSinkId = 'default';
          });
        }
        probe.play().catch(() => {});
      } else if (typeof this.ctx.setSinkId === 'function') {
        this.analyser.connect(this.ctx.destination);
        this.routingMethod = 'context_setSinkId';
        if (this.currentSinkId && this.currentSinkId !== 'default') {
          this.ctx.setSinkId(this.currentSinkId).catch(() => {
            this.currentSinkId = 'default';
          });
        }
      } else {
        this.analyser.connect(this.ctx.destination);
        this.routingMethod = 'system_default';
      }

      this.nextPcmTime = this.ctx.currentTime + 0.04;
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public async setOutputDevice(
    deviceId: string
  ): Promise<{ok: boolean; method: AudioRoutingMethod; fallbackToDefault?: boolean; message?: string}> {
    const requestedId = deviceId || 'default';
    this.currentSinkId = requestedId;
    this.ensureContext();

    if (this.sinkAudioEl && typeof this.sinkAudioEl.setSinkId === 'function') {
      try {
        await this.sinkAudioEl.setSinkId(requestedId);
        if (this.sinkAudioEl.paused) {
          this.sinkAudioEl.play().catch(() => {});
        }
        this.routingMethod = 'element_setSinkId';
        return {ok: true, method: this.routingMethod};
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (requestedId !== 'default') {
          this.currentSinkId = 'default';
          await this.sinkAudioEl.setSinkId('default').catch(() => {});
          return {
            ok: false,
            fallbackToDefault: true,
            method: this.routingMethod,
            message: `Dispositivo anterior no disponible (${msg || 'desconectado'}); restaurada salida predeterminada.`,
          };
        }
        return {
          ok: false,
          method: this.routingMethod,
          message: `No se pudo enrutar a la salida seleccionada (${msg || 'dispositivo no disponible o en modo exclusivo'}).`,
        };
      }
    }

    if (this.ctx && typeof this.ctx.setSinkId === 'function') {
      try {
        await this.ctx.setSinkId(requestedId);
        this.routingMethod = 'context_setSinkId';
        return {ok: true, method: this.routingMethod};
      } catch {
        if (requestedId !== 'default') {
          this.currentSinkId = 'default';
          await this.ctx.setSinkId('default').catch(() => {});
        }
        return {
          ok: false,
          fallbackToDefault: requestedId !== 'default',
          method: this.routingMethod,
          message: 'El navegador bloqueó el cambio directo de salida de audio.',
        };
      }
    }

    this.routingMethod = 'system_default';
    return {
      ok: true,
      method: this.routingMethod,
      message: 'Este navegador no soporta setSinkId; se usa la salida predeterminada de Windows.',
    };
  }

  public setVolume(value: number): void {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0.5));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.025);
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.025);
    }
    if (muted) {
      this.stopEmergencyChimeLoop();
    }
  }

  public setDecodedAudioEnabled(enabled: boolean): void {
    this.decodedAudioEnabled = enabled;
    if (this.decodedGain && this.ctx) {
      this.decodedGain.gain.setTargetAtTime(enabled ? 1 : 0, this.ctx.currentTime, 0.025);
    }
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && this.sinkAudioEl?.paused) {
      this.sinkAudioEl.play().catch(() => {});
    }
  }

  /**
   * Streams real decoded PCM audio frames (from WebSocket TETRA voice decoder or IQ demodulator)
   * through the voice bandpass filter directly into the selected Windows audio output device via setSinkId.
   */
  public pushDecodedPcm(samples: Float32Array, sampleRate: number, channelBandwidthKhz = 25): void {
    if (!this.decodedAudioEnabled || this.muted || samples.length === 0) return;
    const ctx = this.ensureContext();
    const targetNode = this.decodedHighpass ?? this.decodedGain;
    if (!ctx || !targetNode) return;
    if (this.decodedLowpass) {
      this.decodedLowpass.frequency.value = channelBandwidthKhz === 12.5 ? 2800 : 3400;
    }
    if (this.sinkAudioEl?.paused) {
      this.sinkAudioEl.play().catch(() => {});
    }

    const safeRate = Math.max(4000, Math.min(96000, Math.round(sampleRate || 8000)));
    this.packetsReceived++;
    this.lastPacketAt = Date.now();
    this.lastSampleRate = safeRate;

    const buffer = ctx.createBuffer(1, samples.length, safeRate);
    buffer.getChannelData(0).set(samples);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(targetNode);

    const now = ctx.currentTime;
    // Keep jitter buffer tight (20ms–250ms) so live radio stays low-latency
    if (this.nextPcmTime < now + 0.01 || this.nextPcmTime > now + 0.35) {
      this.nextPcmTime = now + 0.03;
    }
    src.start(this.nextPcmTime);
    this.nextPcmTime += buffer.duration;
  }

  /**
   * Routes a live audio input / discriminator MediaStream through a voice bandpass + optional
   * de-emphasis filter chain directly to the selected audio output device (setSinkId).
   */
  public connectInputStream(
    stream: MediaStream,
    channelBandwidthKhz: number,
    deEmphasis: boolean
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.decodedGain) return;
    this.disconnectInputStream();

    const src = ctx.createMediaStreamSource(stream);
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 280;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = channelBandwidthKhz === 12.5 ? 2800 : 3400;

    const deEmph = ctx.createBiquadFilter();
    deEmph.type = 'highshelf';
    deEmph.frequency.value = 1800;
    deEmph.gain.value = deEmphasis ? -6.5 : 0;

    src.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(deEmph);
    deEmph.connect(this.decodedGain);

    this.inputSource = src;
    this.inputFilterChain = [highpass, lowpass, deEmph];
    this.lastSampleRate = ctx.sampleRate || 48000;
    this.lastPacketAt = Date.now();
    if (this.sinkAudioEl?.paused) {
      this.sinkAudioEl.play().catch(() => {});
    }
  }

  public disconnectInputStream(): void {
    try {
      this.inputSource?.disconnect();
      this.inputFilterChain.forEach((n) => n.disconnect());
    } catch {
      // ignore
    }
    this.inputSource = null;
    this.inputFilterChain = [];
  }

  public getAudioTelemetry(): AudioStreamTelemetry {
    const now = Date.now();
    const isPcmRecent = this.lastPacketAt !== null && now - this.lastPacketAt < 1500;
    return {
      packetsReceived: this.packetsReceived,
      lastPacketAt: this.lastPacketAt,
      sampleRate: this.lastSampleRate,
      active: Boolean(this.inputSource || isPcmRecent),
    };
  }

  public resetTelemetry(): void {
    this.packetsReceived = 0;
    this.lastPacketAt = null;
  }

  public playTestTone(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (this.sinkAudioEl?.paused) {
      this.sinkAudioEl.play().catch(() => {});
    }

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1000, now);
    osc.frequency.setValueAtTime(1250, now + 0.14);

    env.gain.setValueAtTime(0.001, now);
    env.gain.exponentialRampToValueAtTime(0.22, now + 0.02);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.36);
  }

  public playEmergencyBurst(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (this.sinkAudioEl?.paused) {
      this.sinkAudioEl.play().catch(() => {});
    }

    const now = ctx.currentTime;
    const freqs = [880, 660, 880, 660];
    freqs.forEach((f, idx) => {
      const start = now + idx * 0.12;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'square';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1800;

      osc.frequency.setValueAtTime(f, start);
      env.gain.setValueAtTime(0.001, start);
      env.gain.exponentialRampToValueAtTime(0.14, start + 0.015);
      env.gain.exponentialRampToValueAtTime(0.001, start + 0.105);

      osc.connect(filter);
      filter.connect(env);
      env.connect(this.masterGain!);
      osc.start(start);
      osc.stop(start + 0.11);
    });
  }

  public startEmergencyChimeLoop(): void {
    if (this.muted) return;
    this.playEmergencyBurst();
    if (this.emergencyInterval !== null) return;
    this.emergencyInterval = window.setInterval(() => {
      if (!this.muted) {
        this.playEmergencyBurst();
      }
    }, 3200);
  }

  public stopEmergencyChimeLoop(): void {
    if (this.emergencyInterval !== null) {
      window.clearInterval(this.emergencyInterval);
      this.emergencyInterval = null;
    }
  }

  public getOutputLevel(): number {
    if (!this.analyser || !this.levelData || this.muted) return 0;
    this.analyser.getByteTimeDomainData(this.levelData);
    let sumSq = 0;
    for (let i = 0; i < this.levelData.length; i++) {
      const norm = (this.levelData[i] - 128) / 128;
      sumSq += norm * norm;
    }
    const rms = Math.sqrt(sumSq / this.levelData.length);
    return Math.min(1, rms * 3.8);
  }

  public dispose(): void {
    this.stopEmergencyChimeLoop();
    this.disconnectInputStream();
    if (this.sinkAudioEl) {
      try {
        this.sinkAudioEl.pause();
        this.sinkAudioEl.srcObject = null;
        this.sinkAudioEl.remove();
      } catch {
        // ignore
      }
      this.sinkAudioEl = null;
    }
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.decodedHighpass = null;
    this.decodedLowpass = null;
    this.decodedGain = null;
    this.masterGain = null;
    this.analyser = null;
    this.destStreamNode = null;
  }
}

export const audioEngine = new TetraAudioEngine();
