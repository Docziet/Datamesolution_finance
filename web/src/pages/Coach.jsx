import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, getLiveWsUrl } from "../api.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useData } from "../lib/store.jsx";
import { useOnline } from "../lib/useOnline.js";
import { answerLocally, buildAiContext } from "../lib/ai/assistant.js";
import { businessData, businessSummary, generalOverview } from "../../../shared/business.js";
import { resolvePeriod } from "../../../shared/periods.js";
import Icon from "../components/Icon.jsx";
import Select from "../components/Select.jsx";
import { PageSkeleton } from "../components/Skeleton.jsx";

const PERSONAL_SUGGESTIONS = [
  "How much did I spend this week?",
  "What's my biggest expense this month?",
  "Will I overspend this month?",
  "How are my budgets?",
  "How can I save more?",
  "How is my financial health?",
];

const BUSINESS_SUGGESTIONS = [
  "How is business profit compared to cash collected?",
  "Which customers are overdue and how much do they owe?",
  "What are my top expense categories this month?",
  "Where can I reduce business costs?",
];

function providerLabel(status) {
  if (!status?.enabled) return "On-device AI";
  if (status.primaryProvider === "gemini") {
    return status.hasAnthropic ? "Gemini AI (Claude fallback)" : "Gemini AI + on-device";
  }
  return "Claude AI + on-device";
}

function encodePcm16Base64(float32) {
  const buf = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function decodePcm16ToFloat32(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  const out = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

export default function Coach() {
  const { user } = useAuth();
  const {
    transactions: txs,
    categories,
    budgets,
    goals,
    businesses,
    tables,
    fmt,
    ready,
  } = useData();
  const online = useOnline();
  const [aiStatus, setAiStatus] = useState({ enabled: false, liveVoice: false, primaryProvider: "on-device" });
  const [workspaceId, setWorkspaceId] = useState("personal");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState([
    {
      role: "assistant",
      engine: "on-device",
      text: "Hi! Ask me about your personal spending, budgets, goals, or start a live voice call to talk through your numbers in real time.",
    },
  ]);

  // Live API (gemini-3.8-live) voice session state & refs
  const [voiceState, setVoiceState] = useState("idle"); // idle | connecting | active
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voiceSpeaking, setVoiceSpeaking] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [liveInputText, setLiveInputText] = useState("");
  const [liveOutputText, setLiveOutputText] = useState("");

  const endRef = useRef(null);
  const wsRef = useRef(null);
  const liveReadyRef = useRef(false);
  const mutedRef = useRef(false);
  const streamRef = useRef(null);
  const captureCtxRef = useRef(null);
  const processorRef = useRef(null);
  const playbackCtxRef = useRef(null);
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef(new Set());
  const pendingInputRef = useRef("");
  const pendingOutputRef = useRef("");

  const personalData = useMemo(() => ({ txs, categories, budgets, goals }), [txs, categories, budgets, goals]);

  useEffect(() => {
    if (online) {
      api
        .aiStatus()
        .then((s) => setAiStatus(s || { enabled: false, liveVoice: false }))
        .catch(() => setAiStatus({ enabled: false, liveVoice: false }));
    }
  }, [online]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, liveInputText, liveOutputText]);

  const stopPlayback = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setVoiceSpeaking(false);
  }, []);

  const stopVoiceSession = useCallback(() => {
    liveReadyRef.current = false;
    stopPlayback();

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (captureCtxRef.current) {
      captureCtxRef.current.close().catch(() => {});
      captureCtxRef.current = null;
    }
    if (playbackCtxRef.current) {
      playbackCtxRef.current.close().catch(() => {});
      playbackCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    pendingInputRef.current = "";
    pendingOutputRef.current = "";
    setLiveInputText("");
    setLiveOutputText("");
    setVoiceMuted(false);
    mutedRef.current = false;
    setVoiceState("idle");
  }, [stopPlayback]);

  useEffect(() => stopVoiceSession, [stopVoiceSession]);

  function buildWorkspaceContext() {
    const now = new Date();
    const period = resolvePeriod("this_month", now);
    if (workspaceId === "personal") {
      return { workspace: "personal", ...buildAiContext(personalData, { now, currency: user.currency }) };
    }
    if (workspaceId === "consolidated") {
      const ov = generalOverview({ personalTx: txs, businesses, tables, period, now });
      return {
        workspace: "consolidated",
        currency: user.currency,
        personal: ov.personal,
        combined: ov.combined,
        businesses: ov.businesses.map((b) => ({
          name: b.business.name,
          revenueMinor: b.summary.revenue,
          cashCollectedMinor: b.summary.cashIn,
          expensesMinor: b.summary.expenses,
          netProfitMinor: b.summary.netProfit,
          outstandingMinor: b.summary.outstanding.totalMinor,
          overdueMinor: b.summary.overdue.minor,
        })),
      };
    }
    const biz = businesses.find((b) => b.id === workspaceId);
    if (!biz) return buildAiContext(personalData, { now, currency: user.currency });
    const s = businessSummary(businessData(tables, biz), period, { now });
    return {
      workspace: biz.name,
      currency: biz.currency || user.currency,
      accounting: s.accounting,
      revenueMinor: s.revenue,
      cogsMinor: s.cogs,
      grossProfitMinor: s.grossProfit,
      expensesMinor: s.expenses,
      netProfitMinor: s.netProfit,
      cashInMinor: s.cashIn,
      cashOutMinor: s.cashOut,
      cashPositionMinor: s.cashPosition,
      creditRepaymentsMinor: s.creditRepayments,
      loanRepaymentsMinor: s.loanRepayments,
      outstandingMinor: s.outstanding.totalMinor,
      overdueMinor: s.overdue.minor,
      overdueCount: s.overdue.count,
      topCategories: s.expenseByCategory.slice(0, 5).map((c) => ({ name: c.name, totalMinor: c.totalMinor })),
    };
  }

  function schedulePcmPlayback(base64Audio) {
    const ctx = playbackCtxRef.current;
    if (!ctx) return;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const float32 = decodePcm16ToFloat32(base64Audio);
    if (!float32.length) return;

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const startTime = Math.max(ctx.currentTime, nextStartTimeRef.current);
    source.start(startTime);
    nextStartTimeRef.current = startTime + buffer.duration;

    activeSourcesRef.current.add(source);
    setVoiceSpeaking(true);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setVoiceSpeaking(false);
      }
    };
  }

  async function startVoiceSession() {
    if (voiceState !== "idle") return;
    setVoiceError("");

    if (!online) {
      setVoiceError("Live voice conversations require an internet connection.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError("Microphone access is not supported in this browser.");
      return;
    }

    setVoiceState("connecting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const captureCtx = new AudioCtx({ sampleRate: 16000 });
      const playbackCtx = new AudioCtx({ sampleRate: 24000 });
      captureCtxRef.current = captureCtx;
      playbackCtxRef.current = playbackCtx;
      if (captureCtx.state === "suspended") await captureCtx.resume();
      if (playbackCtx.state === "suspended") await playbackCtx.resume();

      const wsUrl = await getLiveWsUrl();
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: "setup",
            workspaceId,
            context: buildWorkspaceContext(),
          })
        );
      };

      ws.onmessage = (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.type === "ready") {
          liveReadyRef.current = true;
          setVoiceState("active");
          return;
        }

        if (msg.type === "audio" && msg.data) {
          schedulePcmPlayback(msg.data);
          return;
        }

        if (msg.type === "interrupted") {
          stopPlayback();
          return;
        }

        if (msg.type === "input_transcript" && msg.text) {
          pendingInputRef.current = `${pendingInputRef.current} ${msg.text}`.trim();
          setLiveInputText(pendingInputRef.current);
          return;
        }

        if (msg.type === "output_transcript" && msg.text) {
          pendingOutputRef.current = `${pendingOutputRef.current} ${msg.text}`.trim();
          setLiveOutputText(pendingOutputRef.current);
          return;
        }

        if (msg.type === "turn_complete") {
          const userSpoken = pendingInputRef.current.trim();
          const modelSpoken = pendingOutputRef.current.trim();
          if (userSpoken || modelSpoken) {
            setMessages((prev) => {
              const next = [...prev];
              if (userSpoken) next.push({ role: "user", text: userSpoken });
              if (modelSpoken) {
                next.push({ role: "assistant", engine: "Gemini Live Voice", text: modelSpoken });
              }
              return next;
            });
          }
          pendingInputRef.current = "";
          pendingOutputRef.current = "";
          setLiveInputText("");
          setLiveOutputText("");
          return;
        }

        if (msg.type === "error") {
          setVoiceError(msg.message || "Voice connection error.");
          stopVoiceSession();
        }
      };

      ws.onerror = () => {
        setVoiceError("Could not connect to Live Voice service.");
        stopVoiceSession();
      };

      ws.onclose = () => {
        if (liveReadyRef.current || wsRef.current) {
          stopVoiceSession();
        }
      };

      const sourceNode = captureCtx.createMediaStreamSource(stream);
      const processor = captureCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (e) => {
        if (
          !liveReadyRef.current ||
          mutedRef.current ||
          !wsRef.current ||
          wsRef.current.readyState !== WebSocket.OPEN
        ) {
          return;
        }
        const float32 = e.inputBuffer.getChannelData(0);
        const base64 = encodePcm16Base64(float32);
        wsRef.current.send(JSON.stringify({ type: "audio", data: base64 }));
      };

      sourceNode.connect(processor);
      processor.connect(captureCtx.destination);
    } catch (err) {
      setVoiceError(
        err?.name === "NotAllowedError"
          ? "Microphone permission was denied. Allow mic access in your browser to talk with Voice Coach."
          : err?.message || "Failed to start voice conversation."
      );
      stopVoiceSession();
    }
  }

  function toggleMute() {
    const next = !voiceMuted;
    mutedRef.current = next;
    setVoiceMuted(next);
  }

  function localBusinessFallback(q) {
    const now = new Date();
    const period = resolvePeriod("this_month", now);
    if (workspaceId === "consolidated") {
      const ov = generalOverview({ personalTx: txs, businesses, tables, period, now });
      return `Consolidated snapshot: ${businesses.length} active business(es), business profit ${(ov.combined.businessProfit / 100).toLocaleString()} and outstanding credit ${(ov.combined.outstandingCredit / 100).toLocaleString()} (${(ov.combined.overdue / 100).toLocaleString()} overdue). Connect online AI for deeper narrative analysis.`;
    }
    const biz = businesses.find((b) => b.id === workspaceId);
    if (!biz) return answerLocally(q, personalData, { fmt });
    const s = businessSummary(businessData(tables, biz), period, { now });
    return `${biz.name} (this month): Revenue ${(s.revenue / 100).toLocaleString()}, cash collected ${(s.cashIn / 100).toLocaleString()}, expenses ${(s.expenses / 100).toLocaleString()}, net profit ${(s.netProfit / 100).toLocaleString()}, outstanding receivables ${(s.outstanding.totalMinor / 100).toLocaleString()} (${s.overdue.count} overdue).`;
  }

  async function ask(question) {
    const q = question.trim();
    if (!q || busy) return;
    setInput("");
    setBusy(true);
    setMessages((m) => [...m, { role: "user", text: q }]);

    let reply = null;
    let engine = "on-device";
    if (online && aiStatus.enabled) {
      try {
        const r = await api.aiChat(q, buildWorkspaceContext(), workspaceId);
        if (r?.reply) {
          reply = r.reply;
          engine = r.provider === "gemini" ? "Gemini AI" : r.provider === "anthropic" ? "Claude AI" : "Online AI";
        } else if (r?.fallback) {
          setAiStatus((prev) => ({
            ...prev,
            enabled: false,
            primaryProvider: "on-device",
            notice: r.notice || prev.notice,
          }));
        }
      } catch {
        // fall through to on-device
      }
    }
    if (!reply) {
      reply = workspaceId === "personal" ? answerLocally(q, personalData, { fmt }) : localBusinessFallback(q);
    }
    setMessages((m) => [...m, { role: "assistant", engine, text: reply }]);
    setBusy(false);
  }

  if (!ready) return <PageSkeleton />;

  const suggestions = workspaceId === "personal" ? PERSONAL_SUGGESTIONS : BUSINESS_SUGGESTIONS;

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Ask anything</p>
          <h1>AI Coach</h1>
        </div>
        <div className="coach-toolbar">
          <label className="coach-ws-select">
            <span className="sr-only">Workspace context</span>
            <Select
              value={workspaceId}
              disabled={voiceState !== "idle"}
              onChange={(e) => setWorkspaceId(e.target.value)}
              aria-label="AI Coach workspace"
            >
              <option value="personal">Personal finances</option>
              {businesses.length > 0 && <option value="consolidated">Consolidated (All workspaces)</option>}
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </Select>
          </label>
          <span className={`engine-status ${online && aiStatus.enabled ? "engine-status--online" : ""}`}>
            {online ? providerLabel(aiStatus) : "Offline — on-device AI"}
          </span>
        </div>
      </div>

      <section className={`voice-bar ${voiceState === "active" ? "voice-bar--active" : ""}`}>
        <div className="voice-bar__head">
          <div className="voice-bar__info">
            <div className="voice-bar__icon" aria-hidden="true">
              <Icon name={voiceMuted ? "micOff" : "mic"} size={20} />
            </div>
            <div>
              <div className="voice-bar__title">
                Live Voice Conversation {aiStatus.liveVoice ? "· Gemini Live" : ""}
              </div>
              <div className="voice-bar__sub">
                {voiceState === "connecting"
                  ? "Connecting microphone to Gemini Live…"
                  : voiceState === "active"
                  ? voiceSpeaking
                    ? "Coach is speaking — talk anytime to interrupt."
                    : voiceMuted
                    ? "Microphone muted. Unmute to continue speaking."
                    : "Listening live — ask about spending, profit, cash collected, or overdue accounts."
                  : aiStatus.liveVoice
                  ? "Speak naturally with real-time voice replies powered by Gemini Live."
                  : "Requires GEMINI_API_KEY in server secrets for real-time voice calls."}
              </div>
            </div>
          </div>

          <div className="voice-bar__actions">
            {voiceState === "idle" ? (
              <button
                type="button"
                className="btn btn--primary"
                disabled={!online || !aiStatus.liveVoice}
                onClick={startVoiceSession}
              >
                <Icon name="mic" size={16} /> Start voice call
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={toggleMute}
                  disabled={voiceState !== "active"}
                >
                  <Icon name={voiceMuted ? "micOff" : "mic"} size={16} />
                  {voiceMuted ? "Unmute" : "Mute"}
                </button>
                <button type="button" className="btn btn--danger" onClick={stopVoiceSession}>
                  <Icon name="x" size={16} /> End call
                </button>
              </>
            )}
          </div>
        </div>

        {voiceError && <p className="form-error" role="alert">{voiceError}</p>}

        {(liveInputText || liveOutputText) && (
          <div className="voice-live-transcripts" aria-live="polite">
            {liveInputText && (
              <div className="voice-transcript">
                <span>You (live)</span>
                {liveInputText}
              </div>
            )}
            {liveOutputText && (
              <div className="voice-transcript">
                <span>Datamesolution Coach (live)</span>
                {liveOutputText}
              </div>
            )}
          </div>
        )}
      </section>

      <section className="panel chat">
        <div className="chat__log">
          {messages.map((m, i) => (
            <div key={i} className={`bubble bubble--${m.role}`}>
              <div className="bubble__text">{m.text}</div>
              {m.role === "assistant" && (
                <div className="bubble__engine">
                  {m.engine === "on-device" ? "⚡ On-device" : `✨ ${m.engine}`}
                </div>
              )}
            </div>
          ))}
          {busy && <div className="bubble bubble--assistant"><div className="bubble__text muted">Thinking…</div></div>}
          <div ref={endRef} />
        </div>
        <div className="chat__chips">
          {suggestions.map((s) => (
            <button key={s} type="button" className="chip" onClick={() => ask(s)}>{s}</button>
          ))}
        </div>
        <form className="chat__input" onSubmit={(e) => { e.preventDefault(); ask(input); }}>
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about your finances…" />
          <button className="btn btn--primary" disabled={busy || !input.trim()}>Send</button>
        </form>
        <p className="muted">
          Privacy: on-device AI runs locally. Online Gemini text &amp; live voice (with Claude text fallback) receive only a numeric summary of your selected workspace — never raw transaction notes or customer private details.
        </p>
      </section>
    </div>
  );
}
