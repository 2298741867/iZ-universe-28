import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Bot,
  X,
  Minimize2,
  Maximize2,
  Radio,
  Mic,
  Volume2,
  VolumeX,
  Upload,
  Square,
  Sparkles,
} from 'lucide-react';
import { audioSynth } from '../utils/audio';
import { polluxVoice } from '../services/voiceAssistant';
import {
  livePilotClient,
  LiveConnectionState,
  transcribeAudioBlob,
} from '../services/livePilotVoice';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  time: string;
  source?: string;
}

type CopilotMode = 'fast' | 'standard' | 'deep';
type CopilotRole = 'tactical' | 'engineer' | 'navigator';

interface PolluxCopilotProps {
  isOpen: boolean;
  onClose: () => void;
  flightTelemetry?: {
    score: number;
    distance: number;
    nearMisses?: number;
    shieldEnergy: number;
    difficultyTier: number;
    speed: number;
  };
}

export const PolluxCopilotModal: React.FC<PolluxCopilotProps> = ({
  isOpen,
  onClose,
  flightTelemetry,
}) => {
  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'assistant',
      content:
        'Greetings, Commander. I am Pollux, your cybernetic flight copilot powered by Gemini 4 Hydrogen & Gemini 3.8 Live. Talk to me directly with Live Voice, record audio for Gemini 3.5 Transcribe, or ask tactical flight questions below.',
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      source: 'gemini-4-hydrogen',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState(true);

  // Chatbot Role & Speed/Depth Selector
  const [mode, setMode] = useState<CopilotMode>('standard');
  const [systemRole, setSystemRole] = useState<CopilotRole>('tactical');

  // Audio Recording & Transcription (gemini-3.5-transcribe)
  const [isRecordingClip, setIsRecordingClip] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Live Voice Conversation state (gemini-3.8-live)
  const [liveState, setLiveState] = useState<LiveConnectionState>(livePilotClient.getState());
  const [isLiveSpeaking, setIsLiveSpeaking] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading, isTranscribing]);

  // Subscribe to Gemini Live Voice state & live conversation transcripts
  useEffect(() => {
    const unsubState = livePilotClient.onStateChange((st, err) => {
      setLiveState(st);
      if (st === 'error' && err) setAudioError(err);
    });
    const unsubSpeak = livePilotClient.onSpeakingChange((sp) => setIsLiveSpeaking(sp));

    let pilotBuf = '';
    let polluxBuf = '';
    const unsubTrans = livePilotClient.onTranscript((ev) => {
      if (ev.speaker === 'pilot' && ev.text) {
        pilotBuf += (pilotBuf ? ' ' : '') + ev.text.trim();
      } else if (ev.speaker === 'pollux') {
        if (pilotBuf) {
          const committedPilot = pilotBuf;
          pilotBuf = '';
          setMessages((prev) => [
            ...prev,
            {
              role: 'user',
              content: committedPilot,
              time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              source: 'live-voice',
            },
          ]);
        }
        if (ev.text) {
          polluxBuf += ev.text;
        }
        if (ev.isFinal && polluxBuf.trim()) {
          const committedPollux = polluxBuf.trim();
          polluxBuf = '';
          setMessages((prev) => [
            ...prev,
            {
              role: 'assistant',
              content: committedPollux,
              time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              source: 'gemini-3.8-live',
            },
          ]);
        }
      }
    });

    return () => {
      unsubState();
      unsubSpeak();
      unsubTrans();
    };
  }, []);

  if (!isOpen) return null;

  const toggleLiveVoice = () => {
    setAudioError(null);
    if (liveState === 'connected' || liveState === 'connecting') {
      livePilotClient.disconnect();
    } else {
      void livePilotClient.connect();
    }
  };

  // Start / Stop Recording Audio Clip for gemini-3.5-transcribe
  const toggleRecordTranscribe = async () => {
    setAudioError(null);

    if (isRecordingClip && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecordingClip(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setAudioError('Audio recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recordedChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size === 0) return;

        setIsTranscribing(true);
        try {
          const transcript = await transcribeAudioBlob(blob);
          if (transcript) {
            setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
            audioSynth.playVoiceAck();
          } else {
            setAudioError('No speech detected in the recorded audio.');
          }
        } catch (err: any) {
          setAudioError(err?.message || 'Transcription failed.');
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingClip(true);
      audioSynth.playRadioChirp(true);
    } catch (err: any) {
      setAudioError(err?.message || 'Microphone permission denied.');
    }
  };

  const handleAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setAudioError(null);
    setIsTranscribing(true);
    try {
      const transcript = await transcribeAudioBlob(file);
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        audioSynth.playVoiceAck();
      } else {
        setAudioError('No speech detected in uploaded audio.');
      }
    } catch (err: any) {
      setAudioError(err?.message || 'Audio file transcription failed.');
    } finally {
      setIsTranscribing(false);
    }
  };

  const sendMessage = async (textToSend?: string) => {
    const text = (textToSend || input).trim();
    if (!text || loading) return;

    setAudioError(null);
    const userMsg: Message = {
      role: 'user',
      content: text,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const response = await fetch('/api/pollux/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
          flightTelemetry,
          mode,
          systemRole,
        }),
      });

      const rawBody = await response.text();
      let data: { reply?: string; model?: string; error?: string } = {};
      try {
        data = rawBody ? JSON.parse(rawBody) : {};
      } catch {
        throw new Error(
          response.ok
            ? 'Received an unexpected non-JSON response from Pollux service.'
            : `Pollux service returned HTTP ${response.status}.`
        );
      }
      if (!response.ok) {
        throw new Error(data.error || `Gemini chat request failed (${response.status}).`);
      }

      audioSynth.playStepChime();
      const reply = data.reply || 'Telemetry link steady.';

      if (voiceOutputEnabled && liveState !== 'connected') {
        polluxVoice.speak(reply, 'POLLUX');
      }

      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: reply,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          source: data.model || 'gemini-4-hydrogen',
        },
      ]);
    } catch (err: any) {
      const errText = err?.message || 'Unable to reach Pollux Gemini service.';
      setAudioError(errText);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: `Comms Link Error: ${errText}`,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          source: 'system-error',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const quickPrompts = [
    'Combat strategy for destroying gravity wells?',
    'How does the refractive shield work?',
    'Analyze multi-cloud data gravity',
    'How do I maximize near-miss bonuses?',
  ];

  return (
    <div
      className={`fixed z-50 transition-all duration-300 ${
        isMinimized ? 'bottom-24 right-6 w-72' : 'bottom-20 right-6 w-[410px] max-w-[calc(100vw-2rem)]'
      }`}
    >
      <div className="bg-slate-900/95 border border-cyan-500/40 rounded-2xl shadow-2xl overflow-hidden flex flex-col shadow-cyan-950/50">
        {/* Header */}
        <div className="px-4 py-3 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-cyan-500 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-cyan-500/30">
              <Bot className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-white flex items-center gap-1.5 font-display tracking-wider">
                <span>POLLUX AI COPILOT</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-950 text-cyan-400 border border-cyan-800">
                  {liveState === 'connected' ? 'LIVE AUDIO' : 'ONLINE'}
                </span>
              </div>
              <div className="text-[10px] text-slate-400 font-mono-num flex items-center gap-2">
                <span>Tier {flightTelemetry?.difficultyTier || 1}</span>
                <span>·</span>
                <span>{mode === 'fast' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen'}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 text-slate-400">
            <button
              onClick={toggleLiveVoice}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer flex items-center gap-1 ${
                liveState === 'connected'
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : liveState === 'connecting'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : 'bg-slate-900 text-cyan-300 border-cyan-500/30 hover:border-cyan-400'
              }`}
              title="Real-time voice conversation using gemini-3.8-live"
            >
              <Radio className="w-3 h-3" />
              <span>
                {liveState === 'connected'
                  ? isLiveSpeaking
                    ? 'Speaking'
                    : 'Live On'
                  : liveState === 'connecting'
                    ? 'Linking'
                    : 'Live Voice'}
              </span>
            </button>
            <button
              onClick={() => {
                const next = !voiceOutputEnabled;
                setVoiceOutputEnabled(next);
                if (!next) polluxVoice.stopSpeaking();
              }}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                voiceOutputEnabled
                  ? 'text-cyan-400 hover:text-cyan-300 hover:bg-slate-800'
                  : 'text-slate-500 hover:text-slate-400 hover:bg-slate-800'
              }`}
              title={voiceOutputEnabled ? 'Mute Spoken Replies' : 'Enable Spoken Replies'}
            >
              {voiceOutputEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={() => setIsMinimized(!isMinimized)}
              className="p-1.5 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              title={isMinimized ? 'Expand Copilot' : 'Minimize Copilot'}
            >
              {isMinimized ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={onClose}
              className="p-1.5 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              title="Close Copilot"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Content body */}
        {!isMinimized && (
          <>
            {/* Copilot Role & Reasoning Depth Controls */}
            <div className="px-3 py-2 bg-slate-950/75 border-b border-slate-800/80 flex items-center justify-between gap-2 text-[10px]">
              <div className="flex items-center gap-1">
                {(['tactical', 'engineer', 'navigator'] as CopilotRole[]).map((r) => (
                  <button
                    key={r}
                    onClick={() => setSystemRole(r)}
                    className={`px-2 py-1 rounded-md font-semibold capitalize transition-colors cursor-pointer ${
                      systemRole === r
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-md p-0.5">
                <button
                  onClick={() => setMode('fast')}
                  className={`px-1.5 py-0.5 rounded font-semibold cursor-pointer ${
                    mode === 'fast' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                  title="Fast responses (gemini-3.1-flash-lite)"
                >
                  Fast
                </button>
                <button
                  onClick={() => setMode('standard')}
                  className={`px-1.5 py-0.5 rounded font-semibold cursor-pointer ${
                    mode === 'standard' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
                  }`}
                  title="Balanced chat (gemini-4-hydrogen)"
                >
                  Std
                </button>
                <button
                  onClick={() => setMode('deep')}
                  className={`px-1.5 py-0.5 rounded font-semibold cursor-pointer flex items-center gap-0.5 ${
                    mode === 'deep' ? 'bg-amber-400 text-slate-950' : 'text-slate-400 hover:text-white'
                  }`}
                  title="Deep reasoning (gemini-4-hydrogen XHIGH)"
                >
                  <Sparkles className="w-2.5 h-2.5" />
                  <span>Deep</span>
                </button>
              </div>
            </div>

            {/* Scrollable Chat Thread */}
            <div
              ref={scrollRef}
              className="p-4 space-y-3.5 overflow-y-auto max-h-[300px] min-h-[200px] text-xs font-sans"
            >
              {messages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-1.5 text-[10px] text-slate-400 mb-1 px-1">
                    <span>{msg.role === 'user' ? 'Pilot' : 'Pollux AI'}</span>
                    {msg.source && (
                      <span className="text-[9px] text-cyan-400/80 font-mono">({msg.source})</span>
                    )}
                    <span>·</span>
                    <span>{msg.time}</span>
                  </div>
                  <div
                    className={`p-3 rounded-2xl max-w-[88%] leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-cyan-600 text-white rounded-tr-xs'
                        : 'bg-slate-800/90 text-slate-200 border border-slate-700/60 rounded-tl-xs shadow-inner'
                    }`}
                  >
                    {msg.content}
                  </div>
                </div>
              ))}

              {loading && (
                <div className="flex items-center gap-2 text-xs text-cyan-400 bg-slate-800/70 p-2.5 rounded-xl border border-cyan-500/20 w-fit">
                  <Radio className="w-3.5 h-3.5 animate-spin" />
                  <span>Pollux analyzing flight vector...</span>
                </div>
              )}

              {isTranscribing && (
                <div className="flex items-center gap-2 text-xs text-indigo-300 bg-indigo-950/60 p-2.5 rounded-xl border border-indigo-500/30 w-fit">
                  <Mic className="w-3.5 h-3.5" />
                  <span>Transcribing audio with gemini-3.5-transcribe...</span>
                </div>
              )}
            </div>

            {audioError && (
              <div className="mx-3 mb-2 px-3 py-1.5 rounded-lg bg-rose-950/80 border border-rose-500/40 text-[11px] text-rose-200 flex items-center justify-between gap-2">
                <span className="truncate">{audioError}</span>
                <button
                  onClick={() => setAudioError(null)}
                  className="text-rose-300 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {/* Quick Tactical Prompt Chips */}
            <div className="px-3 py-2 bg-slate-950/60 border-t border-slate-800/80 flex gap-1.5 overflow-x-auto no-scrollbar">
              {quickPrompts.map((prompt, i) => (
                <button
                  key={i}
                  onClick={() => sendMessage(prompt)}
                  className="px-2.5 py-1 rounded-full text-[11px] bg-slate-800 text-slate-300 hover:text-cyan-300 hover:bg-slate-700 whitespace-nowrap transition-colors border border-slate-700 cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>

            {/* Input Form + Audio Transcription (gemini-3.5-transcribe) */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="p-3 bg-slate-950 border-t border-slate-800 flex items-center gap-1.5"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                onChange={handleAudioFileUpload}
                className="hidden"
              />
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  isRecordingClip
                    ? 'Recording audio... click Stop to transcribe'
                    : isTranscribing
                      ? 'Transcribing...'
                      : 'Ask Pollux or record audio...'
                }
                className={`flex-1 min-w-0 bg-slate-900 border rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none transition-colors ${
                  isRecordingClip
                    ? 'border-rose-500 bg-rose-950/25'
                    : 'border-slate-700 focus:border-cyan-400'
                }`}
              />
              <button
                type="button"
                onClick={toggleRecordTranscribe}
                disabled={loading || isTranscribing}
                className={`p-2 rounded-xl border transition-all cursor-pointer shrink-0 ${
                  isRecordingClip
                    ? 'bg-rose-500/25 border-rose-400 text-rose-300'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-cyan-300 hover:border-cyan-500/40'
                }`}
                title={
                  isRecordingClip
                    ? 'Stop recording & transcribe (gemini-3.5-transcribe)'
                    : 'Record mic audio for transcription (gemini-3.5-transcribe)'
                }
              >
                {isRecordingClip ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={loading || isTranscribing || isRecordingClip}
                className="p-2 rounded-xl border bg-slate-900 border-slate-700 text-slate-400 hover:text-indigo-300 hover:border-indigo-500/40 transition-all cursor-pointer shrink-0"
                title="Upload audio clip to transcribe (gemini-3.5-transcribe)"
              >
                <Upload className="w-3.5 h-3.5" />
              </button>
              <button
                type="submit"
                disabled={!input.trim() || loading}
                className="p-2 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 text-white disabled:opacity-40 disabled:cursor-not-allowed hover:from-cyan-400 hover:to-indigo-500 transition-all cursor-pointer shadow-md shadow-cyan-500/20 shrink-0"
                title="Send message"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
