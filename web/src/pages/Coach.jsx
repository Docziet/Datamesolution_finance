import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, getLiveWsUrl } from "../api.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useData } from "../lib/store.jsx";
import { newId } from "../lib/id.js";
import { useOnline } from "../lib/useOnline.js";
import { answerLocally, buildAiContext } from "../lib/ai/assistant.js";
import { businessData, businessSummary, generalOverview } from "../../../shared/business.js";
import { inPeriod, resolvePeriod } from "../../../shared/periods.js";
import Icon from "../components/Icon.jsx";
import Select from "../components/Select.jsx";
import InlineSelectorBar from "../components/InlineSelectorBar.jsx";
import AiShareModal from "../components/AiShareModal.jsx";
import { PageSkeleton } from "../components/Skeleton.jsx";
import { useToast } from "../components/Toast.jsx";
import { formatSingleMessageShare } from "../../../shared/aiExport.js";

const PERSONAL_SUGGESTIONS = [
  "How much did I spend this week?",
  "How much am I owed?",
  "How much do I owe?",
  "What's my biggest expense this month?",
  "How are my budgets?",
  "How is my financial health?",
];

const BUSINESS_SUGGESTIONS = [
  "How is business profit compared to cash collected?",
  "Which customers are overdue and how much do they owe?",
  "How much am I owed across all workspaces?",
  "Where can I reduce business costs?",
];

function providerLabel(status) {
  if (!status?.enabled) return "On-device AI";
  if (status.primaryProvider === "gemini") {
    return status.hasAnthropic ? "Gemini AI (Claude fallback)" : "Gemini AI + on-device";
  }
  return "Claude AI + on-device";
}

function engineBadgeLabel(provider, legacyEngine) {
  if (legacyEngine) return legacyEngine;
  if (provider === "gemini-live") return "Gemini Live Voice";
  if (provider === "gemini") return "Gemini AI";
  if (provider === "anthropic") return "Claude AI";
  if (provider === "online") return "Online AI";
  return "On-device";
}

function formatConvDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
  });
}

function formatConvDateTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${formatConvDate(iso)} · ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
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
  const toast = useToast();
  const {
    transactions: txs,
    categories,
    budgets,
    goals,
    businesses,
    personalLedger,
    unifiedDebt,
    tables,
    aiConversations,
    aiMessages,
    appendAiMessages,
    deleteAiConversation,
    fmt,
    ready,
  } = useData();
  const online = useOnline();

  const [aiStatus, setAiStatus] = useState({ enabled: false, liveVoice: false, primaryProvider: "on-device" });
  const [aiUsage, setAiUsage] = useState(null);
  const [geminiInfoOpen, setGeminiInfoOpen] = useState(false);
  const [shareState, setShareState] = useState(null); // null | { title, workspaceName, messages, singleMessage }

  const [workspaceId, setWorkspaceId] = useState("personal");
  const [activeConvId, setActiveConvId] = useState(null);
  const [startedFresh, setStartedFresh] = useState(false);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [dateFilter, setDateFilter] = useState("all"); // all | today | this_week | this_month | custom
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");

  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingUserMsg, setPendingUserMsg] = useState(null);

  // Live API voice session state & refs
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
  const activeConvRef = useRef(null);
  const [nowAnchor] = useState(() => new Date());

  useEffect(() => {
    activeConvRef.current = activeConvId;
  }, [activeConvId]);

  const personalData = useMemo(
    () => ({ txs, categories, budgets, goals, unifiedDebt }),
    [txs, categories, budgets, goals, unifiedDebt]
  );

  const refreshStatusAndUsage = useCallback(() => {
    if (!online) return;
    api
      .aiStatus()
      .then((s) => setAiStatus(s || { enabled: false, liveVoice: false }))
      .catch(() => setAiStatus({ enabled: false, liveVoice: false }));
    api
      .aiUsage()
      .then((u) => setAiUsage(u || null))
      .catch(() => {});
  }, [online]);

  useEffect(() => {
    refreshStatusAndUsage();
  }, [refreshStatusAndUsage]);

  // Select most recent persisted conversation on first load unless user started a fresh chat
  useEffect(() => {
    if (!ready) return;
    if (activeConvId && !aiConversations.some((c) => c.id === activeConvId)) {
      setActiveConvId(null);
    }
    if (!activeConvId && !startedFresh && aiConversations.length > 0) {
      const latest = aiConversations[0];
      setActiveConvId(latest.id);
      if (
        latest.workspaceId === "personal" ||
        latest.workspaceId === "consolidated" ||
        businesses.some((b) => b.id === latest.workspaceId)
      ) {
        setWorkspaceId(latest.workspaceId);
      }
    }
  }, [ready, activeConvId, startedFresh, aiConversations, businesses]);

  const activeConversation = useMemo(
    () => aiConversations.find((c) => c.id === activeConvId) || null,
    [aiConversations, activeConvId]
  );

  const activeMessages = useMemo(() => {
    const saved = activeConvId
      ? aiMessages.filter((m) => m.conversationId === activeConvId)
      : [];
    const list = saved.map((m) => ({
      id: m.id,
      role: m.role,
      text: m.content,
      engine: engineBadgeLabel(m.provider),
      createdAt: m.createdAt,
    }));
    if (pendingUserMsg && pendingUserMsg.convId === (activeConvId || pendingUserMsg.convId)) {
      const alreadySaved = list.some(
        (m) => m.role === "user" && m.text === pendingUserMsg.text && Math.abs(new Date(m.createdAt) - new Date(pendingUserMsg.createdAt)) < 15_000
      );
      if (!alreadySaved) {
        list.push({
          id: "pending-user",
          role: "user",
          text: pendingUserMsg.text,
          createdAt: pendingUserMsg.createdAt,
        });
      }
    }
    if (list.length === 0) {
      return [
        {
          id: "welcome",
          role: "assistant",
          engine: "On-device",
          text: "Hi! Ask me about your personal spending, budgets, goals, business performance, or start a live voice call to talk through your numbers in real time.",
        },
      ];
    }
    return list;
  }, [activeConvId, aiMessages, pendingUserMsg]);

  const msgCountByConv = useMemo(() => {
    const map = new Map();
    for (const m of aiMessages) {
      map.set(m.conversationId, (map.get(m.conversationId) || 0) + 1);
    }
    return map;
  }, [aiMessages]);

  const filteredConversations = useMemo(() => {
    const ql = searchQ.trim().toLowerCase();
    const filterPeriod = dateFilter !== "all" && dateFilter !== "custom" ? resolvePeriod(dateFilter, nowAnchor) : null;
    const fromMs = customFrom ? new Date(`${customFrom}T00:00:00`).getTime() : null;
    const toMs = customTo ? new Date(`${customTo}T23:59:59.999`).getTime() : null;

    return aiConversations.filter((c) => {
      const stamp = c.lastMessageAt || c.createdAt;
      if (filterPeriod && !inPeriod(stamp, filterPeriod)) return false;
      if (dateFilter === "custom" && (fromMs != null || toMs != null)) {
        const ms = new Date(stamp).getTime();
        if (fromMs != null && ms < fromMs) return false;
        if (toMs != null && ms > toMs) return false;
      }
      if (ql) {
        const matchesTitle = (c.title || "").toLowerCase().includes(ql);
        const matchesMsg = aiMessages.some(
          (m) => m.conversationId === c.id && (m.content || "").toLowerCase().includes(ql)
        );
        if (!matchesTitle && !matchesMsg) return false;
      }
      return true;
    });
  }, [aiConversations, aiMessages, searchQ, dateFilter, customFrom, customTo, nowAnchor]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeMessages.length, busy, liveInputText, liveOutputText]);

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
    const debtPositionSummary = unifiedDebt
      ? {
          totalOwedToMeMinor: unifiedDebt.totalOwedToMeMinor,
          totalIOweMinor: unifiedDebt.totalIOweMinor,
          netDebtPositionMinor: unifiedDebt.netDebtPositionMinor,
          totalOverdueMinor: unifiedDebt.totalOverdueMinor,
          topCounterparties: (unifiedDebt.contacts || []).slice(0, 6).map((c) => ({
            name: c.displayName,
            owedToMeMinor: c.receivableMinor,
            iOweMinor: c.payableMinor,
            overdueMinor: c.totalOverdueMinor,
            workspaces: c.workspaces,
          })),
        }
      : null;

    if (workspaceId === "personal") {
      return {
        workspace: "personal",
        ...buildAiContext(personalData, { now, currency: user.currency }),
        ownPersonalCashMinor: personalLedger.userPersonalCashMinor,
        borrowedOutstandingMinor: personalLedger.borrowedOutstandingMinor,
        lentOutstandingMinor: personalLedger.lentOutstandingMinor,
        reimbursementReceivableMinor: personalLedger.reimbursementReceivableMinor,
        thirdPartyCashHeldMinor: personalLedger.thirdPartyCashHeldMinor,
        debtPosition: debtPositionSummary,
      };
    }
    if (workspaceId === "consolidated") {
      const ov = generalOverview({ personalTx: txs, businesses, tables, period, now, userCurrency: user?.currency || "NGN" });
      return {
        workspace: "consolidated",
        currency: user.currency,
        personal: ov.personal,
        combined: ov.combined,
        debtPosition: debtPositionSummary,
        businesses: ov.businesses.map((b) => ({
          name: b.business.name,
          currency: b.business.currency,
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
            const convTarget = activeConvRef.current || newId();
            const entries = [];
            if (userSpoken) entries.push({ role: "user", content: userSpoken, createdAt: new Date().toISOString() });
            if (modelSpoken) {
              entries.push({
                role: "assistant",
                content: modelSpoken,
                provider: "gemini-live",
                model: aiStatus.liveModel || null,
                createdAt: new Date(Date.now() + 5).toISOString(),
              });
            }
            appendAiMessages(convTarget, entries, {
              workspaceId,
              titleIfPlaceholder: userSpoken || "Live Voice Conversation",
            }).then((savedId) => {
              if (savedId) {
                setActiveConvId(savedId);
                setStartedFresh(false);
              }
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
      const ov = generalOverview({ personalTx: txs, businesses, tables, period, now, userCurrency: user?.currency || "NGN" });
      return `Consolidated snapshot: ${businesses.length} active business(es), business profit ${(ov.combined.businessProfit / 100).toLocaleString()} and outstanding credit ${(ov.combined.outstandingCredit / 100).toLocaleString()} (${(ov.combined.overdue / 100).toLocaleString()} overdue). Connect online AI for deeper narrative analysis.`;
    }
    const biz = businesses.find((b) => b.id === workspaceId);
    if (!biz) return answerLocally(q, personalData, { fmt });
    const s = businessSummary(businessData(tables, biz), period, { now });
    return `${biz.name} (this month): Revenue ${(s.revenue / 100).toLocaleString()}, cash collected ${(s.cashIn / 100).toLocaleString()}, expenses ${(s.expenses / 100).toLocaleString()}, net profit ${(s.netProfit / 100).toLocaleString()}, outstanding receivables ${(s.outstanding.totalMinor / 100).toLocaleString()} (${s.overdue.count} overdue).`;
  }

  function startNewConversation() {
    setActiveConvId(null);
    setStartedFresh(true);
    setPendingUserMsg(null);
    setHistoryDrawerOpen(false);
  }

  function openConversation(conv) {
    setActiveConvId(conv.id);
    setStartedFresh(false);
    setPendingUserMsg(null);
    if (
      conv.workspaceId === "personal" ||
      conv.workspaceId === "consolidated" ||
      businesses.some((b) => b.id === conv.workspaceId)
    ) {
      setWorkspaceId(conv.workspaceId);
    }
    setHistoryDrawerOpen(false);
  }

  async function handleDeleteConversation(e, conv) {
    e.stopPropagation();
    await deleteAiConversation(conv.id);
    if (activeConvId === conv.id) {
      setActiveConvId(null);
      setStartedFresh(true);
    }
    toast.info("Conversation removed from history");
  }

  async function ask(question) {
    const q = question.trim();
    if (!q || busy) return;
    setInput("");
    setBusy(true);

    const targetConvId = activeConvId || newId();
    const userCreatedAt = new Date().toISOString();
    setPendingUserMsg({ convId: targetConvId, text: q, createdAt: userCreatedAt });

    const priorTurns = activeConvId
      ? aiMessages
          .filter((m) => m.conversationId === activeConvId)
          .slice(-8)
          .map((m) => ({ role: m.role, text: m.content }))
      : [];

    let reply = null;
    let provider = "on-device";
    let model = null;
    let ragSources = [];
    let ragMode = null;

    if (online && aiStatus.enabled) {
      try {
        const r = await api.aiChat(q, buildWorkspaceContext(), workspaceId, priorTurns);
        if (Array.isArray(r?.sources)) ragSources = r.sources;
        if (r?.retrievalMode) ragMode = r.retrievalMode;
        if (r?.reply) {
          reply = r.reply;
          provider = r.provider || "online";
          model = r.model || null;
        } else if (r?.fallback) {
          if (r.quotaExceeded) {
            toast.info(r.notice || "Monthly cloud AI quota reached — using on-device AI.");
          }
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
      provider = "on-device";
    }

    const assistantCreatedAt = new Date(Math.max(Date.now(), new Date(userCreatedAt).getTime() + 10)).toISOString();
    const savedId = await appendAiMessages(
      targetConvId,
      [
        { role: "user", content: q, createdAt: userCreatedAt },
        { role: "assistant", content: reply, provider, model, createdAt: assistantCreatedAt },
      ],
      { workspaceId, titleIfPlaceholder: q }
    );
    if (ragSources.length > 0) {
      try {
        const metaKey = `dm_ai_sources_${assistantCreatedAt}`;
        sessionStorage.setItem(metaKey, JSON.stringify({ sources: ragSources, mode: ragMode }));
      } catch {
        // ignore storage quota
      }
    }
    setActiveConvId(savedId || targetConvId);
    setStartedFresh(false);
    setPendingUserMsg(null);
    setBusy(false);
    if (online) {
      api.aiUsage().then((u) => setAiUsage(u || null)).catch(() => {});
    }
  }

  if (!ready) return <PageSkeleton />;

  const suggestions = workspaceId === "personal" ? PERSONAL_SUGGESTIONS : BUSINESS_SUGGESTIONS;
  const workspaceLabel = (ws) => {
    if (!ws || ws === "personal") return "Personal";
    if (ws === "consolidated") return "Consolidated";
    return businesses.find((b) => b.id === ws)?.name || "Business";
  };

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Persistent Multi-Turn Assistant</p>
          <h1>AI Coach</h1>
          <InlineSelectorBar
            items={[
              {
                id: "workspace",
                icon: "coach",
                value: workspaceId,
                disabled: voiceState !== "idle",
                ariaLabel: "AI Coach workspace",
                options: [
                  { value: "personal", label: "Personal finances" },
                  ...(businesses.length > 0
                    ? [{ value: "consolidated", label: "Consolidated (All workspaces)" }]
                    : []),
                  ...businesses.map((b) => ({ value: b.id, label: b.name })),
                ],
                onChange: setWorkspaceId,
              },
            ]}
          />
        </div>
        <div className="coach-toolbar">
          <button
            type="button"
            className="btn btn--ghost btn--small coach-history-toggle"
            onClick={() => setHistoryDrawerOpen((v) => !v)}
          >
            History ({aiConversations.length})
          </button>
          <button
            type="button"
            className="btn btn--primary btn--small"
            onClick={startNewConversation}
          >
            <Icon name="plus" size={14} /> New conversation
          </button>
          <button
            type="button"
            className={`engine-status engine-status--btn ${online && aiStatus.enabled ? "engine-status--online" : ""}`}
            onClick={() => setGeminiInfoOpen(true)}
            title="Inspect Gemini connection, privacy controls, and integration options"
          >
            <Icon name="info" size={14} />
            <span>{online ? providerLabel(aiStatus) : "Offline — on-device AI"}</span>
          </button>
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

      <div className="coach-shell">
        <aside
          className={`panel coach-history ${historyDrawerOpen ? "coach-history--open" : ""}`}
          aria-label="Conversation history"
        >
          <div className="panel__head" style={{ marginBottom: 10 }}>
            <h2 style={{ margin: 0 }}>Conversations ({aiConversations.length})</h2>
            <button
              type="button"
              className="btn btn--ghost btn--small"
              onClick={startNewConversation}
            >
              <Icon name="plus" size={14} /> New
            </button>
          </div>

          <div className="coach-history__filters">
            <span className="filters__searchwrap">
              <Icon name="search" size={15} />
              <input
                className="filters__search"
                placeholder="Search conversations…"
                aria-label="Search conversations"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
              />
            </span>
            <Select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Filter conversations by date"
            >
              <option value="all">All dates</option>
              <option value="today">Today</option>
              <option value="this_week">This week</option>
              <option value="this_month">This month</option>
              <option value="custom">Custom date range</option>
            </Select>
            {dateFilter === "custom" && (
              <div className="filters__dates">
                <input
                  type="date"
                  className="filters__date"
                  aria-label="Conversation filter start date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                />
                <input
                  type="date"
                  className="filters__date"
                  aria-label="Conversation filter end date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                />
              </div>
            )}
          </div>

          {filteredConversations.length === 0 ? (
            <p className="muted" style={{ marginTop: 12 }}>
              {aiConversations.length === 0
                ? "Your saved conversations will appear here automatically."
                : "No conversations match your current date or search filter."}
            </p>
          ) : (
            <ul className="coach-conv-list">
              {filteredConversations.map((c) => {
                const isActive = c.id === activeConvId;
                const count = msgCountByConv.get(c.id) || 0;
                return (
                  <li key={c.id} className={`coach-conv-item ${isActive ? "coach-conv-item--active" : ""}`}>
                    <button
                      type="button"
                      className="coach-conv-item__btn"
                      onClick={() => openConversation(c)}
                    >
                      <strong className="coach-conv-item__title">{c.title}</strong>
                      <span className="coach-conv-item__meta">
                        <span>{formatConvDateTime(c.lastMessageAt || c.createdAt)}</span>
                        <span>{workspaceLabel(c.workspaceId)} · {count} msg{count === 1 ? "" : "s"}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="coach-conv-item__act"
                      aria-label={`Share conversation ${c.title}`}
                      title="Share or export conversation"
                      onClick={(e) => {
                        e.stopPropagation();
                        const convMsgs = aiMessages
                          .filter((m) => m.conversationId === c.id)
                          .map((m) => ({
                            id: m.id,
                            role: m.role,
                            text: m.content,
                            engine: engineBadgeLabel(m.provider),
                            createdAt: m.createdAt,
                          }));
                        setShareState({
                          title: c.title,
                          workspaceName: workspaceLabel(c.workspaceId),
                          messages: convMsgs,
                          singleMessage: null,
                        });
                      }}
                    >
                      <Icon name="share" size={14} />
                    </button>
                    <button
                      type="button"
                      className="coach-conv-item__del"
                      aria-label={`Delete conversation ${c.title}`}
                      onClick={(e) => handleDeleteConversation(e, c)}
                    >
                      <Icon name="x" size={14} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        <section className="panel chat">
          <div className="chat__thread-bar">
            <div className="chat__thread-info">
              <strong>{activeConversation ? activeConversation.title : "New conversation"}</strong>
              <small>
                {activeConversation
                  ? `Started ${formatConvDate(activeConversation.createdAt)} · ${workspaceLabel(activeConversation.workspaceId)}`
                  : `${workspaceLabel(workspaceId)} workspace · Ready for your question`}
              </small>
            </div>
            <div className="chat__thread-actions">
              {activeMessages.some((m) => m.id !== "welcome") && (
                <button
                  type="button"
                  className="btn btn--ghost btn--small"
                  onClick={() =>
                    setShareState({
                      title: activeConversation?.title || "AI Conversation",
                      workspaceName: workspaceLabel(activeConversation?.workspaceId || workspaceId),
                      messages: activeMessages,
                      singleMessage: null,
                    })
                  }
                >
                  <Icon name="share" size={14} /> Share / Card
                </button>
              )}
              {aiUsage && (
                <button
                  type="button"
                  className="chat__quota-btn"
                  onClick={() => setGeminiInfoOpen(true)}
                >
                  {aiUsage.monthlyRequests}/{aiUsage.monthlyLimit} monthly cloud queries ({aiUsage.planName})
                </button>
              )}
            </div>
          </div>

          <div className="chat__log">
            {activeMessages.map((m) => (
              <div key={m.id} className={`bubble bubble--${m.role}`}>
                <div className="bubble__text">{m.text}</div>
                {m.role === "assistant" && m.createdAt && (() => {
                  try {
                    const raw = sessionStorage.getItem(`dm_ai_sources_${m.createdAt}`);
                    if (!raw) return null;
                    const parsed = JSON.parse(raw);
                    if (!Array.isArray(parsed?.sources) || !parsed.sources.length) return null;
                    return (
                      <div className="bubble__sources" aria-label="Answer sources">
                        {parsed.sources.slice(0, 4).map((src, idx) => (
                          <span key={idx} className={`rag-src rag-src--${src.kind}`}>
                            {src.kind === "live_financial" ? "Live DB" : "Doc"}: {src.title}
                          </span>
                        ))}
                      </div>
                    );
                  } catch {
                    return null;
                  }
                })()}
                {m.id !== "welcome" && (
                  <div className={`bubble__engine ${m.role === "user" ? "bubble__engine--user" : ""}`}>
                    <span>
                      {m.role === "assistant"
                        ? `${m.engine === "On-device" ? "On-device" : m.engine}${m.createdAt ? ` · ${formatConvDateTime(m.createdAt)}` : ""}`
                        : m.createdAt
                          ? formatConvDateTime(m.createdAt)
                          : "You"}
                    </span>
                    <span className="bubble__actions">
                      <button
                        type="button"
                        className="bubble__act-btn"
                        aria-label="Copy message"
                        title="Copy message"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(
                              formatSingleMessageShare({
                                text: m.text,
                                engine: m.role === "assistant" ? m.engine : "You",
                                createdAt: m.createdAt,
                                workspaceName: workspaceLabel(activeConversation?.workspaceId || workspaceId),
                              })
                            );
                            toast.success("Message copied");
                          } catch {
                            toast.error("Could not copy message");
                          }
                        }}
                      >
                        <Icon name="copy" size={13} />
                      </button>
                      <button
                        type="button"
                        className="bubble__act-btn"
                        aria-label="Share message as card or text"
                        title="Share card or export"
                        onClick={() =>
                          setShareState({
                            title: activeConversation?.title || "AI Coach Insight",
                            workspaceName: workspaceLabel(activeConversation?.workspaceId || workspaceId),
                            messages: activeMessages,
                            singleMessage: m,
                          })
                        }
                      >
                        <Icon name="share" size={13} />
                      </button>
                    </span>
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
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={activeConversation ? "Continue this conversation…" : "Ask about your finances…"}
            />
            <button className="btn btn--primary" disabled={busy || !input.trim()}>Send</button>
          </form>
          <p className="muted">
            Privacy &amp; Grounding: Live financial totals are queried directly from your isolated PostgreSQL account records. Technical &amp; feature questions draw from non-secret app documentation via pgvector semantic search. No passwords, keys, or other users&apos; data are ever accessed.
          </p>
        </section>
      </div>

      {geminiInfoOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Gemini Account and Integration Options"
          onClick={() => setGeminiInfoOpen(false)}
        >
          <div className="modal-card modal-card--wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">AI Architecture &amp; Access Controls</p>
                <h2 style={{ margin: 0 }}>Gemini Account &amp; Integration Options</h2>
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                aria-label="Close Gemini info"
                onClick={() => setGeminiInfoOpen(false)}
              >
                <Icon name="x" size={16} />
              </button>
            </div>

            <div className="gemini-info-stack">
              <div className="gemini-info-card">
                <strong>Current Connection &amp; Plan Usage</strong>
                <ul>
                  <li>
                    <span>Primary online engine:</span>{" "}
                    <b>{aiStatus.hasGemini ? "Gemini Text & Gemini Live Voice" : aiStatus.hasAnthropic ? "Claude Fallback" : "On-device AI only"}</b>
                  </li>
                  <li>
                    <span>Authentication &amp; secret handling:</span>{" "}
                    <b>Server-side API credentials only (never stored in browser code)</b>
                  </li>
                  <li>
                    <span>Context sent to AI:</span>{" "}
                    <b>Numeric workspace totals only (never raw transaction notes or customer contacts)</b>
                  </li>
                  {aiUsage && (
                    <li>
                      <span>Your {aiUsage.planName} allowance:</span>{" "}
                      <b>{aiUsage.monthlyRequests} / {aiUsage.monthlyLimit} cloud requests used this month</b>
                    </li>
                  )}
                </ul>
              </div>

              <div className="gemini-info-card gemini-info-card--notice">
                <strong>Important distinction: Consumer Gemini vs. Gemini API</strong>
                <p>
                  Signing in with Google authenticates your Datamesolution Finance identity only. Google does not provide an OAuth API to spend a user&apos;s personal <em>gemini.google.com</em> or Google One AI Premium subscription inside third-party apps. We never ask for your Google password or expose API keys on the frontend.
                </p>
              </div>

              <div className="gemini-info-options">
                <div>
                  <strong>1. Built-in Managed Quota (Active)</strong>
                  <p className="muted">
                    Uses the app&apos;s secure backend Gemini API key up to your subscription allowance ({aiUsage?.monthlyLimit || 25} queries/month on Free, higher on paid tiers), with zero setup or unexpected Google Cloud bills for you.
                  </p>
                </div>
                <div>
                  <strong>2. Server-Managed Deployment Key</strong>
                  <p className="muted">
                    For dedicated or self-hosted deployments, an administrator sets <code>GEMINI_API_KEY</code> in server secrets so Gemini usage bills cleanly under that Google Cloud project&apos;s own limits.
                  </p>
                </div>
                <div>
                  <strong>3. Offline On-Device Financial AI</strong>
                  <p className="muted">
                    Always included free of charge when offline or when your monthly cloud allowance is reached — computes answers strictly on your device.
                  </p>
                </div>
              </div>
            </div>

            <div className="modal-card__foot">
              <button type="button" className="btn btn--primary" onClick={() => setGeminiInfoOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      <AiShareModal
        open={Boolean(shareState)}
        title={shareState?.title || activeConversation?.title || "AI Conversation"}
        workspaceName={shareState?.workspaceName || workspaceLabel(activeConversation?.workspaceId || workspaceId)}
        messages={shareState?.messages || activeMessages}
        singleMessage={shareState?.singleMessage || null}
        onClose={() => setShareState(null)}
      />
    </div>
  );
}
