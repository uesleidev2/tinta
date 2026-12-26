import type { IceServerConfig, Logger, PeerMessage, SignalPayload } from '@tinta/shared';
import { FrameDecoder, FrameEncoder, FramingError } from './framing.js';
import { LinkEmitter, type LinkState, type PeerLink } from './link.js';

export type RtcPeerConnectionFactory = (config: RTCConfiguration) => RTCPeerConnection;

/** The browser's RTCPeerConnection, or null where WebRTC is unavailable (then guests use the relay). */
export function defaultRtcFactory(): RtcPeerConnectionFactory | null {
  if (typeof globalThis.RTCPeerConnection !== 'function') return null;
  return (config) => new RTCPeerConnection(config);
}

export interface WebRtcLink extends PeerLink {
  readonly kind: 'direct';
  /** True while the answerer has no peer connection and waits for the offerer's (re)offer. */
  readonly awaitingOffer: boolean;
  handleSignal(payload: SignalPayload): void;
}

export interface WebRtcLinkOptions {
  /** The guest offers and creates the DataChannels; the host answers. */
  role: 'offerer' | 'answerer';
  iceServers: IceServerConfig[];
  createPeerConnection: RtcPeerConnectionFactory;
  sendSignal(payload: SignalPayload): void;
  log: Logger;
  connectTimeoutMs: number;
  maxRestarts?: number;
}

const HIGH_WATER = 1024 * 1024;
const LOW_WATER = 256 * 1024;
const DEFAULT_MAX_RESTARTS = 2;

type ChannelLabel = 'reliable' | 'unreliable';

export function createWebRtcLink(options: WebRtcLinkOptions): WebRtcLink {
  return new WebRtcPeerLink(options);
}

class WebRtcPeerLink implements WebRtcLink {
  readonly kind = 'direct';
  private current: LinkState = 'connecting';
  private readonly events: LinkEmitter;
  private readonly encoder = new FrameEncoder();
  private readonly decoders: Record<ChannelLabel, FrameDecoder> = { reliable: new FrameDecoder(), unreliable: new FrameDecoder() };
  private readonly log: Logger;
  private readonly maxRestarts: number;
  private pc: RTCPeerConnection | null = null;
  private channels: Record<ChannelLabel, RTCDataChannel | null> = { reliable: null, unreliable: null };
  private generation = 0;
  private everOpened = false;
  private restarts = 0;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private remoteDescriptionSet = false;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private queue: string[] = [];
  private queueHead = 0;

  constructor(private readonly options: WebRtcLinkOptions) {
    this.log = options.log;
    this.events = new LinkEmitter(options.log);
    this.maxRestarts = options.maxRestarts ?? DEFAULT_MAX_RESTARTS;
    if (options.role === 'offerer') this.setupPeer();
    this.startConnectTimer();
  }

  get state(): LinkState {
    return this.current;
  }

  get awaitingOffer(): boolean {
    return this.options.role === 'answerer' && this.pc === null && this.current !== 'closed';
  }

  onMessage(listener: (message: unknown) => void): () => void {
    return this.events.onMessage(listener);
  }

  onState(listener: (state: LinkState) => void): () => void {
    return this.events.onState(listener);
  }

  send(message: PeerMessage, reliable: boolean): void {
    if (this.current !== 'open') return;
    const frames = this.encoder.encode(JSON.stringify(message));
    if (reliable) {
      for (const frame of frames) this.queue.push(frame);
      this.drain();
      return;
    }
    const channel = this.channels.unreliable;
    if (!channel || channel.readyState !== 'open' || channel.bufferedAmount > HIGH_WATER) return;
    try {
      for (const frame of frames) channel.send(frame);
    } catch (error) {
      this.log.warn('unreliable send failed', error);
    }
  }

  handleSignal(payload: SignalPayload): void {
    if (this.current === 'closed') return;
    switch (payload.type) {
      case 'restart':
        this.onRemoteRestart();
        return;
      case 'description':
        void this.onDescription(payload.description);
        return;
      case 'candidate':
        this.onCandidate(payload.candidate);
        return;
    }
  }

  close(): void {
    if (this.current === 'closed') return;
    this.teardown();
    this.setState('closed');
    this.events.clear();
  }

  private setState(state: LinkState): void {
    if (this.current === state) return;
    this.current = state;
    this.events.state(state);
  }

  private setupPeer(): void {
    const generation = ++this.generation;
    const pc = this.options.createPeerConnection({ iceServers: this.options.iceServers });
    this.pc = pc;
    this.remoteDescriptionSet = false;
    this.pendingCandidates = [];
    pc.onicecandidate = (event) => {
      if (generation !== this.generation) return;
      const c = event.candidate;
      this.options.sendSignal({
        type: 'candidate',
        candidate: c
          ? { candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex, usernameFragment: c.usernameFragment }
          : null,
      });
    };
    pc.oniceconnectionstatechange = () => {
      if (generation === this.generation && pc.iceConnectionState === 'failed') this.fail('ice failed');
    };
    pc.onconnectionstatechange = () => {
      if (generation === this.generation && pc.connectionState === 'failed') this.fail('connection failed');
    };
    if (this.options.role === 'offerer') {
      this.attachChannel(pc.createDataChannel('reliable', { ordered: true }), generation);
      this.attachChannel(pc.createDataChannel('unreliable', { ordered: false, maxRetransmits: 0 }), generation);
      void this.makeOffer(pc, generation);
    } else {
      pc.ondatachannel = (event) => {
        if (generation === this.generation) this.attachChannel(event.channel, generation);
      };
    }
  }

  private async makeOffer(pc: RTCPeerConnection, generation: number): Promise<void> {
    try {
      const offer = await pc.createOffer();
      if (generation !== this.generation) return;
      await pc.setLocalDescription(offer);
      if (generation !== this.generation) return;
      this.sendDescription(pc);
    } catch (error) {
      if (generation !== this.generation) return;
      this.log.warn('creating offer failed', error);
      this.fail('offer failed');
    }
  }

  private sendDescription(pc: RTCPeerConnection): void {
    const description = pc.localDescription;
    if (!description) throw new Error('local description missing after setLocalDescription');
    this.options.sendSignal({ type: 'description', description: { type: description.type, sdp: description.sdp } });
  }

  private async onDescription(description: RTCSessionDescriptionInit): Promise<void> {
    if (this.options.role === 'answerer') {
      if (description.type !== 'offer') return;
      if (this.pc) this.teardownPeer();
      this.setupPeer();
    } else if (description.type !== 'answer' || !this.pc || this.remoteDescriptionSet) {
      return;
    }
    const pc = this.pc;
    if (!pc) return;
    const generation = this.generation;
    try {
      await pc.setRemoteDescription(description);
      if (generation !== this.generation) return;
      this.remoteDescriptionSet = true;
      const queued = this.pendingCandidates;
      this.pendingCandidates = [];
      for (const candidate of queued) this.addCandidate(pc, candidate);
      if (this.options.role === 'answerer') {
        const answer = await pc.createAnswer();
        if (generation !== this.generation) return;
        await pc.setLocalDescription(answer);
        if (generation !== this.generation) return;
        this.sendDescription(pc);
      }
    } catch (error) {
      if (generation !== this.generation) return;
      this.log.warn('applying remote description failed', error);
      this.fail('negotiation failed');
    }
  }

  private onCandidate(candidate: RTCIceCandidateInit | null): void {
    const pc = this.pc;
    if (!pc || candidate === null) return;
    if (!this.remoteDescriptionSet) {
      this.pendingCandidates.push(candidate);
      return;
    }
    this.addCandidate(pc, candidate);
  }

  private addCandidate(pc: RTCPeerConnection, candidate: RTCIceCandidateInit): void {
    pc.addIceCandidate(candidate).catch((error: unknown) => {
      this.log.warn('adding ICE candidate failed', error);
    });
  }

  private attachChannel(channel: RTCDataChannel, generation: number): void {
    const label = channel.label;
    if (label !== 'reliable' && label !== 'unreliable') {
      this.log.warn('closing unexpected data channel', label);
      channel.close();
      return;
    }
    this.channels[label] = channel;
    if (label === 'reliable') {
      channel.bufferedAmountLowThreshold = LOW_WATER;
      channel.onbufferedamountlow = () => {
        if (generation === this.generation) this.drain();
      };
    }
    channel.onopen = () => {
      if (generation === this.generation && label === 'reliable') this.onReliableOpen();
    };
    channel.onclose = () => {
      if (generation === this.generation && label === 'reliable') this.fail('reliable channel closed');
    };
    channel.onerror = (event) => {
      if (generation === this.generation) this.log.warn(`${label} channel error`, event);
    };
    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (generation === this.generation) this.receive(label, event.data);
    };
    if (label === 'reliable' && channel.readyState === 'open') this.onReliableOpen();
  }

  private onReliableOpen(): void {
    if (this.current === 'open') return;
    this.clearConnectTimer();
    this.everOpened = true;
    this.setState('open');
    this.drain();
  }

  private receive(label: ChannelLabel, data: unknown): void {
    if (typeof data !== 'string') {
      this.log.warn('dropping non-text frame');
      return;
    }
    let json: string | null;
    try {
      json = this.decoders[label].push(data);
    } catch (error) {
      if (!(error instanceof FramingError)) throw error;
      this.log.warn('dropping bad frame', error.message);
      return;
    }
    if (json !== null) this.events.deliver(json);
  }

  private drain(): void {
    const channel = this.channels.reliable;
    if (!channel || channel.readyState !== 'open') return;
    try {
      while (this.queueHead < this.queue.length && channel.bufferedAmount <= HIGH_WATER) {
        channel.send(this.queue[this.queueHead]!);
        this.queueHead++;
      }
    } catch (error) {
      this.log.warn('reliable send failed', error);
      this.fail('send failed');
      return;
    }
    if (this.queueHead === this.queue.length) {
      this.queue = [];
      this.queueHead = 0;
    } else if (this.queueHead > 1024) {
      this.queue = this.queue.slice(this.queueHead);
      this.queueHead = 0;
    }
  }

  private startConnectTimer(): void {
    this.clearConnectTimer();
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null;
      this.fail('connect timeout');
    }, this.options.connectTimeoutMs);
  }

  private clearConnectTimer(): void {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.connectTimer = null;
  }

  /** A link that never opened closes (so the guest can fall back to relay); an open one restarts a few times. */
  private fail(reason: string): void {
    if (this.current === 'closed') return;
    if (!this.everOpened || this.restarts >= this.maxRestarts) {
      this.log.info(`direct link closed: ${reason}`);
      this.close();
      return;
    }
    this.restarts++;
    this.log.info(`direct link restarting (${this.restarts}/${this.maxRestarts}): ${reason}`);
    this.options.sendSignal({ type: 'restart' });
    this.restartLocally();
  }

  private onRemoteRestart(): void {
    if (this.options.role === 'offerer' && this.current === 'connecting' && this.pc) return;
    if (!this.everOpened || this.restarts >= this.maxRestarts) {
      this.log.info('direct link closed: remote restart not allowed');
      this.close();
      return;
    }
    this.restarts++;
    this.restartLocally();
  }

  private restartLocally(): void {
    this.teardown();
    this.setState('connecting');
    if (this.options.role === 'offerer') this.setupPeer();
    this.startConnectTimer();
  }

  private teardownPeer(): void {
    this.generation++;
    for (const label of ['reliable', 'unreliable'] as const) {
      const channel = this.channels[label];
      if (!channel) continue;
      channel.onopen = null;
      channel.onclose = null;
      channel.onerror = null;
      channel.onmessage = null;
      channel.onbufferedamountlow = null;
      channel.close();
      this.channels[label] = null;
    }
    const pc = this.pc;
    if (pc) {
      pc.onicecandidate = null;
      pc.oniceconnectionstatechange = null;
      pc.onconnectionstatechange = null;
      pc.ondatachannel = null;
      pc.close();
      this.pc = null;
    }
    this.remoteDescriptionSet = false;
    this.pendingCandidates = [];
    this.decoders.reliable.reset();
    this.decoders.unreliable.reset();
  }

  private teardown(): void {
    this.clearConnectTimer();
    this.teardownPeer();
    this.queue = [];
    this.queueHead = 0;
  }
}
