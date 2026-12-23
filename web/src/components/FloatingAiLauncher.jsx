import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useData } from "../lib/store.jsx";
import { usePopup } from "../context/PopupContext.jsx";
import { answerLocally } from "../lib/ai/assistant.js";
import AiShareModal from "./AiShareModal.jsx";
import Icon from "./Icon.jsx";

const QUICK_PROMPTS = [
  "How are my budgets?",
  "How much am I owed?",
  "Will I overspend this month?",
];

const HIDDEN_PREFIXES = ["/coach", "/admin"];

/**
 * Compact floating AI Assistant quick-launcher that lets users ask fast,
 * on-device financial questions from any page and share cards or transcripts.
 */
export default function FloatingAiLauncher() {
  const location = useLocation();
  const navigate = useNavigate();
  const { transactions, categories, budgets, goals, unifiedDebt, fmt } = useData();
  const popup = usePopup();

  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [shareState, setShareState] = useState(null); // null | { singleMessage: msg|null }
  const [messages, setMessages] = useState([
    {
      id: "ai-welcome",
      role: "assistant",
      engine: "On-device",
      text: "Need a quick check on your spending, budgets, or balances owed? Ask below or open the full AI Assistant.",
    },
  ]);
  const endRef = useRef(null);

  const isHiddenRoute = HIDDEN_PREFIXES.some(
    (p) => location.pathname === p || location.pathname.startsWith(`${p}/`)
  );
  const overlayBlocking = Boolean(
    !shareState && (popup?.centreOpen || popup?.budgetWizardOpen || popup?.hasOpenModal)
  );

  useEffect(() => {
    if (!open || shareState) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, shareState]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, open]);

  if (isHiddenRoute || overlayBlocking) return null;

  const hasUserMessages = messages.some((m) => m.id !== "ai-welcome");

  function ask(rawText) {
    const clean = String(rawText || "").trim();
    if (!clean) return;
    const answer = answerLocally(
      clean,
      { txs: transactions, categories, budgets, goals, unifiedDebt },
      { now: new Date(), fmt }
    );
    const stamp = Date.now();
    const createdAt = new Date(stamp).toISOString();
    setMessages((prev) => [
      ...prev.slice(-8),
      { id: `u-${stamp}`, role: "user", text: clean, createdAt },
      { id: `a-${stamp}`, role: "assistant", engine: "On-device", text: answer, createdAt },
    ]);
    setQuestion("");
  }

  function handleSubmit(e) {
    e.preventDefault();
    ask(question);
  }

  return (
    <>
      <div className="fab-dock fab-dock--ai">
        {open && (
          <div
            className="ai-quick-panel"
            role="region"
            aria-label="Quick AI Assistant"
          >
            <div className="ai-quick-panel__head">
              <div className="ai-quick-panel__title">
                <span className="ai-quick-panel__badge" aria-hidden="true">
                  <Icon name="coach" size={14} />
                </span>
                <div>
                  <strong>AI Assistant</strong>
                  <small>Instant on-device answers</small>
                </div>
              </div>
              <div className="ai-quick-panel__head-actions">
                {hasUserMessages && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--small modal-close-btn"
                    aria-label="Share quick chat as card or text"
                    title="Share chat"
                    onClick={() => setShareState({ singleMessage: null })}
                  >
                    <Icon name="share" size={15} />
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn--ghost btn--small modal-close-btn"
                  aria-label="Close quick AI panel"
                  onClick={() => setOpen(false)}
                >
                  <Icon name="x" size={16} />
                </button>
              </div>
            </div>

            <div className="ai-quick-panel__body">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`ai-quick-msg ai-quick-msg--${m.role}`}
                >
                  <div>{m.text}</div>
                  {m.id !== "ai-welcome" && (
                    <div className="ai-quick-msg__foot">
                      <button
                        type="button"
                        className="ai-quick-msg__share"
                        aria-label="Share message as card or text"
                        title="Share card"
                        onClick={() => setShareState({ singleMessage: m })}
                      >
                        <Icon name="share" size={12} /> Share
                      </button>
                    </div>
                  )}
                </div>
              ))}
              <div ref={endRef} />
            </div>

            <div className="ai-quick-chips">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="ai-quick-chip"
                  onClick={() => ask(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>

            <form className="ai-quick-form" onSubmit={handleSubmit}>
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask about spending or debt…"
                aria-label="Ask AI Assistant a quick question"
              />
              <button
                type="submit"
                className="btn btn--primary btn--small"
                aria-label="Send question"
                disabled={!question.trim()}
              >
                <Icon name="send" size={15} />
              </button>
            </form>

            <button
              type="button"
              className="ai-quick-open-full"
              onClick={() => {
                setOpen(false);
                navigate("/coach");
              }}
            >
              Open full AI Assistant &amp; Voice →
            </button>
          </div>
        )}

        <button
          type="button"
          className={`fab-btn fab-btn--ai ${open ? "is-open" : ""}`}
          aria-label={open ? "Close AI Assistant quick panel" : "Ask AI Assistant"}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name={open ? "x" : "coach"} size={20} />
        </button>
      </div>

      <AiShareModal
        open={Boolean(shareState)}
        title="Quick AI Check-in"
        workspaceName="Personal"
        messages={messages}
        singleMessage={shareState?.singleMessage || null}
        onClose={() => setShareState(null)}
      />
    </>
  );
}
