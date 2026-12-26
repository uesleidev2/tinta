/*
 * Just enough of RTCPeerConnection / RTCDataChannel to drive webrtc-link without a browser. Two fake peer
 * connections "connect" once the offerer applies the answer; channels then open in pairs.
 */

type Handler<E> = ((event: E) => void) | null;

export class FakeChannel {
  readyState: RTCDataChannelState = 'connecting';
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  onopen: Handler<Event> = null;
  onclose: Handler<Event> = null;
  onerror: Handler<Event> = null;
  onmessage: Handler<{ data: unknown }> = null;
  onbufferedamountlow: Handler<Event> = null;
  peer: FakeChannel | null = null;
  stalled = false;
  readonly sent: string[] = [];
  private held: string[] = [];

  constructor(
    readonly label: string,
    readonly init: RTCDataChannelInit = {},
  ) {}

  send(data: string): void {
    if (this.readyState !== 'open') throw new Error('channel not open');
    this.sent.push(data);
    if (this.stalled) {
      this.held.push(data);
      this.bufferedAmount += data.length;
      return;
    }
    this.transmit(data);
  }

  /** Delivers everything held while stalled and signals that the buffer drained. */
  release(): void {
    this.stalled = false;
    const held = this.held;
    this.held = [];
    this.bufferedAmount = 0;
    for (const data of held) this.transmit(data);
    this.onbufferedamountlow?.(new Event('bufferedamountlow'));
  }

  open(): void {
    this.readyState = 'open';
    this.onopen?.(new Event('open'));
  }

  close(): void {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    const peer = this.peer;
    queueMicrotask(() => {
      if (peer && peer.readyState !== 'closed') {
        peer.readyState = 'closed';
        peer.onclose?.(new Event('close'));
      }
    });
  }

  private transmit(data: string): void {
    const peer = this.peer;
    queueMicrotask(() => {
      if (peer && peer.readyState === 'open') peer.onmessage?.({ data });
    });
  }
}

let nextPcId = 0;
const registry = new Map<string, FakePeerConnection>();

export interface FakeRtcOptions {
  /** When false, applying the answer never opens the channels (simulates unreachable peers). */
  connects?: boolean;
}

export class FakePeerConnection {
  readonly id = `pc${nextPcId++}`;
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  iceConnectionState: RTCIceConnectionState = 'new';
  connectionState: RTCPeerConnectionState = 'new';
  onicecandidate: Handler<{ candidate: { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null; usernameFragment: string | null } | null }> = null;
  oniceconnectionstatechange: Handler<Event> = null;
  onconnectionstatechange: Handler<Event> = null;
  ondatachannel: Handler<{ channel: FakeChannel }> = null;
  readonly channels: FakeChannel[] = [];
  readonly candidates: RTCIceCandidateInit[] = [];
  closed = false;

  constructor(
    readonly config: RTCConfiguration,
    private readonly options: FakeRtcOptions,
  ) {
    registry.set(this.id, this);
  }

  createDataChannel(label: string, init?: RTCDataChannelInit): FakeChannel {
    const channel = new FakeChannel(label, init);
    this.channels.push(channel);
    return channel;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'offer', sdp: this.id };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'answer', sdp: this.id };
  }

  async setLocalDescription(description: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = description;
    queueMicrotask(() => {
      this.onicecandidate?.({ candidate: { candidate: `candidate:${this.id}`, sdpMid: '0', sdpMLineIndex: 0, usernameFragment: null } });
      this.onicecandidate?.({ candidate: null });
    });
  }

  async setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescription = description;
    if (description.type !== 'answer' || this.options.connects === false) return;
    const answerer = registry.get(description.sdp ?? '');
    if (!answerer) throw new Error('unknown answerer');
    queueMicrotask(() => this.connect(answerer));
  }

  async addIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    this.candidates.push(candidate);
  }

  close(): void {
    this.closed = true;
    for (const channel of this.channels) channel.close();
  }

  /** Simulates the network path dying. */
  failIce(): void {
    this.iceConnectionState = 'failed';
    this.oniceconnectionstatechange?.(new Event('iceconnectionstatechange'));
  }

  private connect(answerer: FakePeerConnection): void {
    if (this.closed || answerer.closed) return;
    for (const local of this.channels) {
      const remote = new FakeChannel(local.label, local.init);
      answerer.channels.push(remote);
      local.peer = remote;
      remote.peer = local;
      answerer.ondatachannel?.({ channel: remote });
    }
    for (const local of this.channels) {
      local.peer!.open();
      local.open();
    }
  }
}

/** A factory usable as RtcPeerConnectionFactory; keeps every connection it created. */
export function fakeRtcFactory(options: FakeRtcOptions = {}) {
  const created: FakePeerConnection[] = [];
  const factory = (config: RTCConfiguration): RTCPeerConnection => {
    const pc = new FakePeerConnection(config, options);
    created.push(pc);
    return pc as unknown as RTCPeerConnection;
  };
  return { factory, created };
}
