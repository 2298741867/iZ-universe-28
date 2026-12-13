/**
 * Real-Time Gemini Live Voice Client (gemini-3.8-live) & Audio Transcription (gemini-3.5-transcribe)
 * Streams 16kHz mono PCM mic input to /api/live-pilot WebSocket and plays back
 * gapless 24kHz mono PCM audio from Gemini Live API, while supporting cockpit tool actions.
 */

import { audioSynth } from '../utils/audio';
import { FlightTelemetryContext, VoiceActionType } from './voiceAssistant';

export type LiveConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface LivePilotTranscriptEvent {
  speaker: 'pilot' | 'pollux';
  text: string;
  isFinal?: boolean;
}

function float32To16kPcmBase64(input: Float32Array, sourceSampleRate: number): string {
  let samples = input;
  if (sourceSampleRate !== 16000 && sourceSampleRate > 16000) {
    const ratio = sourceSampleRate / 16000;
    const newLength = Math.floor(input.length / ratio);
    const downsampled = new Float32Array(newLength);
    for (let i = 0; i < newLength; i++) {
      downsampled[i] = input[Math.floor(i * ratio)];
    }
    samples = downsampled;
  }

  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm24kToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const floatData = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    floatData[i] = view.getInt16(i * 2, true) / 32768.0;
  }
  return floatData;
}

class LivePilotVoiceClient {
  private ws: WebSocket | null = null;
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private silenceGain: GainNode | null = null;
  private telemetryIntervalId: number | null = null;

  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;

  private state: LiveConnectionState = 'disconnected';
  private micMuted = false;
  private speaking = false;

  private telemetryProvider: () => FlightTelemetryContext = () => ({
    score: 0,
    distance: 0,
    nearMisses: 0,
    shieldEnergy: 1.0,
    speed: 14.0,
    difficultyTier: 1
  });

  private actionHandler: (action: VoiceActionType) => void = () => {};

  // Event subscribers
  private stateListeners = new Set<(state: LiveConnectionState, error?: string) => void>();
  private speakingListeners = new Set<(speaking: boolean) => void>();
  private transcriptListeners = new Set<(ev: LivePilotTranscriptEvent) => void>();
  private actionBadgeListeners = new Set<(action: VoiceActionType, label: string) => void>();

  public getState(): LiveConnectionState {
    return this.state;
  }

  public isMicMuted(): boolean {
    return this.micMuted;
  }

  public setTelemetryProvider(provider: () => FlightTelemetryContext): void {
    this.telemetryProvider = provider;
  }

  public setActionHandler(handler: (action: VoiceActionType) => void): void {
    this.actionHandler = handler;
  }

  public onStateChange(cb: (state: LiveConnectionState, error?: string) => void): () => void {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  }

  public onSpeakingChange(cb: (speaking: boolean) => void): () => void {
    this.speakingListeners.add(cb);
    return () => this.speakingListeners.delete(cb);
  }

  public onTranscript(cb: (ev: LivePilotTranscriptEvent) => void): () => void {
    this.transcriptListeners.add(cb);
    return () => this.transcriptListeners.delete(cb);
  }

  public onActionBadge(cb: (action: VoiceActionType, label: string) => void): () => void {
    this.actionBadgeListeners.add(cb);
    return () => this.actionBadgeListeners.delete(cb);
  }

  private emitState(next: LiveConnectionState, error?: string): void {
    this.state = next;
    this.stateListeners.forEach((cb) => cb(next, error));
  }

  private emitSpeaking(speaking: boolean): void {
    if (this.speaking === speaking) return;
    this.speaking = speaking;
    this.speakingListeners.forEach((cb) => cb(speaking));
  }

  private emitTranscript(ev: LivePilotTranscriptEvent): void {
    this.transcriptListeners.forEach((cb) => cb(ev));
  }

  public setMicMuted(muted: boolean): void {
    this.micMuted = muted;
  }

  public async connect(): Promise<void> {
    if (this.state === 'connecting' || this.state === 'connected') return;

    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.emitState('error', 'Microphone access is unavailable in this browser context.');
      return;
    }

    this.emitState('connecting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      this.mediaStream = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

      this.inputCtx = new AudioCtx({ sampleRate: 16000 });
      this.outputCtx = new AudioCtx({ sampleRate: 24000 });

      if (this.inputCtx.state === 'suspended') await this.inputCtx.resume();
      if (this.outputCtx.state === 'suspended') await this.outputCtx.resume();

      const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const basePath = window.location.pathname.endsWith('/')
        ? window.location.pathname.slice(0, -1)
        : window.location.pathname.replace(/\/[^/]*$/, '');
      const ws = new WebSocket(`${wsProtocol}//${window.location.host}${basePath}/api/live-pilot`);
      this.ws = ws;

      ws.onopen = () => {
        // Wait for server 'ready' once Gemini Live session initializes
        try {
          ws.send(JSON.stringify({ type: 'telemetry', telemetry: this.telemetryProvider() }));
        } catch {
          // Ignore
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'ready') {
            this.emitState('connected');
            audioSynth.playRadioChirp(true);
            this.startMicStreaming();
            this.startTelemetrySync();
          } else if (msg.type === 'audio' && msg.data) {
            this.enqueueOutputAudio(msg.data);
          } else if (msg.type === 'interrupted') {
            this.stopOutputPlayback();
          } else if (msg.type === 'inputTranscript' && msg.text) {
            this.emitTranscript({ speaker: 'pilot', text: msg.text });
          } else if (msg.type === 'outputTranscript' && msg.text) {
            this.emitTranscript({ speaker: 'pollux', text: msg.text });
          } else if (msg.type === 'turnComplete') {
            this.emitTranscript({ speaker: 'pollux', text: '', isFinal: true });
          } else if (msg.type === 'action' && msg.action) {
            this.handleServerAction(msg.action as VoiceActionType);
          } else if (msg.type === 'error') {
            this.emitState('error', msg.message || 'Live voice session encountered an error.');
            this.disconnect(true);
          } else if (msg.type === 'closed') {
            this.disconnect();
          }
        } catch {
          // Ignore malformed packets
        }
      };

      ws.onerror = () => {
        this.emitState('error', 'WebSocket connection to Pollux Live API failed.');
        this.disconnect(true);
      };

      ws.onclose = () => {
        if (this.state !== 'error') {
          this.disconnect();
        }
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not open microphone for Pollux Live Voice.';
      this.emitState('error', msg);
      this.disconnect(true);
    }
  }

  private startMicStreaming(): void {
    if (!this.inputCtx || !this.mediaStream || !this.ws) return;

    const source = this.inputCtx.createMediaStreamSource(this.mediaStream);
    const processor = this.inputCtx.createScriptProcessor(4096, 1, 1);
    const silenceGain = this.inputCtx.createGain();
    silenceGain.gain.value = 0;

    source.connect(processor);
    processor.connect(silenceGain);
    silenceGain.connect(this.inputCtx.destination);

    this.sourceNode = source;
    this.processorNode = processor;
    this.silenceGain = silenceGain;

    processor.onaudioprocess = (e) => {
      if (this.micMuted || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      const channelData = e.inputBuffer.getChannelData(0);
      const base64 = float32To16kPcmBase64(channelData, this.inputCtx?.sampleRate || 16000);
      this.ws.send(JSON.stringify({ type: 'audio', data: base64 }));
    };
  }

  private startTelemetrySync(): void {
    if (this.telemetryIntervalId !== null) {
      window.clearInterval(this.telemetryIntervalId);
    }
    this.telemetryIntervalId = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(
          JSON.stringify({
            type: 'telemetry',
            telemetry: this.telemetryProvider()
          })
        );
      }
    }, 1500);
  }

  private enqueueOutputAudio(base64Pcm: string): void {
    if (!this.outputCtx) return;
    if (this.outputCtx.state === 'suspended') {
      void this.outputCtx.resume();
    }

    const floatSamples = base64Pcm24kToFloat32(base64Pcm);
    if (floatSamples.length === 0) return;

    const audioBuffer = this.outputCtx.createBuffer(1, floatSamples.length, 24000);
    audioBuffer.getChannelData(0).set(floatSamples);

    const source = this.outputCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.outputCtx.destination);

    const now = this.outputCtx.currentTime;
    const startAt = Math.max(now, this.nextStartTime);
    source.start(startAt);
    this.nextStartTime = startAt + audioBuffer.duration;

    this.activeSources.add(source);
    this.emitSpeaking(true);

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.emitSpeaking(false);
      }
    };
  }

  private stopOutputPlayback(): void {
    this.activeSources.forEach((src) => {
      try {
        src.stop();
      } catch {
        // Ignore already stopped
      }
    });
    this.activeSources.clear();
    this.nextStartTime = 0;
    this.emitSpeaking(false);
  }

  private handleServerAction(action: VoiceActionType): void {
    audioSynth.playVoiceAck();
    this.actionHandler(action);

    const badgeLabels: Record<VoiceActionType, string> = {
      FIRE_LASERS: 'LASERS FIRED',
      FIRE_MISSILES: 'SEEKERS LAUNCHED',
      ACTIVATE_SHIELD: 'SHIELD ENGAGED',
      DEACTIVATE_SHIELD: 'SHIELD DROPPED',
      RELAUNCH_GAME: 'RELAUNCHED',
      SAVE_TO_DRIVE: 'DRIVE OPENED',
      STATUS_REPORT: 'TELEMETRY',
      TOGGLE_AUDIO: 'AUDIO TOGGLED',
      AI_CONVERSATION: 'LIVE COMMS'
    };
    this.actionBadgeListeners.forEach((cb) => cb(action, badgeLabels[action] || action));
  }

  public sendTextMessage(text: string): void {
    const trimmed = text.trim();
    if (!trimmed || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'text', text: trimmed }));
  }

  public disconnect(preserveError: boolean = false): void {
    if (this.telemetryIntervalId !== null) {
      window.clearInterval(this.telemetryIntervalId);
      this.telemetryIntervalId = null;
    }

    this.stopOutputPlayback();

    if (this.processorNode) {
      this.processorNode.disconnect();
      this.processorNode.onaudioprocess = null;
      this.processorNode = null;
    }
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.silenceGain) {
      this.silenceGain.disconnect();
      this.silenceGain = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }
    if (this.inputCtx) {
      void this.inputCtx.close();
      this.inputCtx = null;
    }
    if (this.outputCtx) {
      void this.outputCtx.close();
      this.outputCtx = null;
    }
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      if (sock.readyState === WebSocket.OPEN || sock.readyState === WebSocket.CONNECTING) {
        sock.close();
      }
    }

    if (!preserveError && this.state !== 'disconnected') {
      audioSynth.playRadioChirp(false);
      this.emitState('disconnected');
    } else if (preserveError && this.state !== 'error') {
      this.emitState('error');
    }
  }
}

export const livePilotClient = new LivePilotVoiceClient();

/**
 * Transcribe a recorded Blob or uploaded audio File using Gemini gemini-3.5-transcribe
 */
export async function transcribeAudioBlob(blob: Blob, prompt?: string): Promise<string> {
  const arrayBuffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const audioBase64 = btoa(binary);
  const mimeType = blob.type || 'audio/webm';

  const res = await fetch('/api/audio/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audioBase64,
      mimeType,
      prompt
    })
  });

  const rawBody = await res.text();
  let data: { transcript?: string; error?: string } = {};
  try {
    data = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    throw new Error(
      res.ok
        ? 'Received an unexpected non-JSON transcription response.'
        : `Audio transcription endpoint returned HTTP ${res.status}.`
    );
  }
  if (!res.ok) {
    throw new Error(data.error || `Audio transcription failed (${res.status}).`);
  }
  return data.transcript || '';
}
