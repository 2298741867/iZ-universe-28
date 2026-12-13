import { GoogleGenAI } from '@google/genai';
import { telemetry } from '../telemetry/otel';

export type GenieMoveKey =
  | 'key_w'
  | 'key_a'
  | 'key_s'
  | 'key_d'
  | 'arrow_up'
  | 'arrow_down'
  | 'arrow_left'
  | 'arrow_right';

export interface GenieSessionController {
  interactionId: string;
  sendKey: (action: 'key_down' | 'key_up', input: GenieMoveKey) => Promise<void>;
  steerWorld: (text: string) => Promise<boolean>;
  stop: () => Promise<void>;
}

export async function mintGenieSessionToken(params: {
  regionId: string;
  regionName: string;
}): Promise<{ interactionId: string; authToken: string }> {
  const res = await fetch('/api/genie/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params)
  });

  const rawText = await res.text();
  let parsed: Record<string, unknown> = {};
  if (rawText) {
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      throw new Error(`Invalid server response (${res.status}) while requesting Genie 4 token.`);
    }
  }

  if (!res.ok) {
    throw new Error(
      typeof parsed.error === 'string' && parsed.error
        ? parsed.error
        : `Failed to start Genie 4 session (HTTP ${res.status}).`
    );
  }

  const interactionId = typeof parsed.interactionId === 'string' ? parsed.interactionId : '';
  const authToken = typeof parsed.authToken === 'string' ? parsed.authToken : '';

  if (!interactionId || !authToken) {
    throw new Error('Server returned an incomplete Genie 4 ephemeral session token.');
  }

  return { interactionId, authToken };
}

export async function startGenieWorld(params: {
  videoEl: HTMLVideoElement;
  regionId: string;
  regionName: string;
  worldPrompt: string;
  onConnected?: (interactionId: string) => void;
  onError: (message: string) => void;
  onEnded: () => void;
}): Promise<GenieSessionController> {
  const { videoEl, regionId, regionName, worldPrompt, onConnected, onError, onEnded } = params;

  const otelSpan = telemetry.startSpan('genie4.webrtc.session', {
    'world.region_id': regionId,
    'world.region_name': regionName,
    'genie.model': 'models/genie-4'
  });

  const { interactionId, authToken } = await mintGenieSessionToken({ regionId, regionName });
  otelSpan.addEvent('genie.auth_token.minted', { interaction_id: interactionId });

  const clientAi = new GoogleGenAI({
    apiKey: authToken,
    apiVersion: 'v1beta'
  });

  const session = await clientAi.interactions.connect(interactionId, {
    transport: 'webrtc'
  });
  session.transport.setVideoElement(videoEl);
  otelSpan.addEvent('genie.webrtc.connected', { interaction_id: interactionId });

  let stopped = false;

  const ended = (async () => {
    try {
      for await (const event of session.receive()) {
        if (event.event_type === 'error') {
          const msg = event.error?.message ?? 'Genie 4 session error.';
          otelSpan.addEvent('genie.error', { message: msg });
          onError(msg);
        } else if (event.event_type === 'interaction.completed') {
          otelSpan.addEvent('genie.completed', { interaction_id: interactionId });
          if (!stopped) {
            onEnded();
          }
        }
      }
    } catch (err) {
      if (!stopped) {
        onError(err instanceof Error ? err.message : String(err));
      }
    }
  })();

  // Mandatory first event: world_setup with strict protobuf schema (no "type" inside world_prompt)
  await session.send({
    event_type: 'world_setup',
    world_prompt: { text: worldPrompt }
  });
  otelSpan.addEvent('genie.world_setup.sent', { prompt_chars: worldPrompt.length });
  onConnected?.(interactionId);

  const sendKey = async (action: 'key_down' | 'key_up', input: GenieMoveKey) => {
    if (stopped) return;
    try {
      await session.send({
        event_type: 'user_action',
        action,
        input
      });
    } catch {
      // Ignore input sends during teardown
    }
  };

  let cooldownUntil = 0;
  const steerWorld = async (text: string): Promise<boolean> => {
    if (stopped || Date.now() < cooldownUntil) return false;
    cooldownUntil = Date.now() + 2000;
    otelSpan.addEvent('genie.world.steer', { directive: text.slice(0, 80) });
    for (let i = 0; i < 10; i++) {
      if (stopped) break;
      try {
        await session.send(text);
      } catch {
        break;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    return true;
  };

  const stop = async () => {
    if (stopped) return;
    stopped = true;
    try {
      await session.complete();
      await ended;
      otelSpan.end({ ok: true });
    } catch {
      try {
        session.detach();
      } catch {
        // Ignore detach failure
      }
      otelSpan.end({ ok: false, message: 'Session terminated via detach fallback' });
    }
  };

  return { interactionId, sendKey, steerWorld, stop };
}
