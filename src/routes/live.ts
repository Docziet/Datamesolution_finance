import type http from "node:http";
import { GoogleGenAI, Modality, type Session } from "@google/genai";
import { WebSocket, WebSocketServer } from "ws";
import { db } from "../db/index.ts";
import { aiUsageLogs } from "../db/schema.ts";
import { authenticateToken, parseCookie } from "../middleware/auth.ts";

const LIVE_MODEL = "gemini-3.8-live";

const LIVE_SYSTEM = `You are the Datamesolution Finance live voice AI assistant for individuals and businesses in Nigeria.
Speak naturally, warmly, and concisely (2-4 spoken sentences per turn unless asked for more detail).
Rules:
1. Use ONLY the numbers provided in the workspace JSON summary; never invent balances, revenue, profit, or transactions.
2. Always state currency figures clearly in the user's currency (default Nigerian Naira / ₦).
3. Distinguish earned income and sales revenue from Loan Received (liability), Owner Capital Contributions, Loan Given (receivable), Principal Repayments (reduce liability, while only interest/fees count as expense), and third-party funds held for others.
4. When asked who owes money, what is overdue, or cross-workspace debt totals, cite the debtPosition figures directly.
5. Give practical next steps without recommending specific investment products or giving legal/tax advice. If numbers are missing, mention what to record in the app.`;

export function attachLiveServer(server: http.Server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url || "/", "http://localhost");
    if (url.pathname !== "/api/live") {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req, url);
    });
  });

  wss.on("connection", async (ws: WebSocket, req: http.IncomingMessage, url: URL) => {
    const safeSend = (payload: Record<string, unknown>) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    const headerAuth = req.headers.authorization || "";
    const token =
      url.searchParams.get("token") ||
      (headerAuth.startsWith("Bearer ") ? headerAuth.slice(7).trim() : null) ||
      parseCookie(req.headers.cookie, "dm_session");

    const user = await authenticateToken(token);
    if (!user) {
      safeSend({ type: "error", message: "Please sign in to start a live voice conversation." });
      ws.close(4401, "Unauthorized");
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      safeSend({
        type: "error",
        message: "Live voice conversations require GEMINI_API_KEY configured on the server.",
      });
      ws.close(4503, "GEMINI_API_KEY missing");
      return;
    }

    let session: Session | null = null;
    let started = false;
    let closed = false;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (session) {
        try {
          session.close();
        } catch {
          // ignore close errors
        }
        session = null;
      }
    };

    const startLiveSession = async (workspaceId = "personal", context: unknown = {}) => {
      if (started || closed) return;
      started = true;

      const compactCtx = JSON.stringify(context ?? {}).slice(0, 20_000);
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });

      try {
        session = await ai.live.connect({
          model: LIVE_MODEL,
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: "Zephyr" } },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: {
              parts: [
                {
                  text: `${LIVE_SYSTEM}\n\nUser: ${user.name} (${user.currency})\nWorkspace (${workspaceId}) financial summary JSON:\n${compactCtx}`,
                },
              ],
            },
          },
          callbacks: {
            onopen: () => {
              safeSend({ type: "ready", model: LIVE_MODEL });
            },
            onmessage: (msg) => {
              const content = msg.serverContent;
              if (!content) return;

              if (content.interrupted) {
                safeSend({ type: "interrupted" });
              }
              if (content.inputTranscription?.text) {
                safeSend({ type: "input_transcript", text: content.inputTranscription.text });
              }
              if (content.outputTranscription?.text) {
                safeSend({ type: "output_transcript", text: content.outputTranscription.text });
              }

              const parts = content.modelTurn?.parts || [];
              for (const part of parts) {
                if (part.inlineData?.data && part.inlineData?.mimeType?.startsWith("audio/")) {
                  safeSend({
                    type: "audio",
                    data: part.inlineData.data,
                    mimeType: part.inlineData.mimeType,
                  });
                } else if (part.text) {
                  safeSend({ type: "text", text: part.text });
                }
              }

              if (content.turnComplete) {
                safeSend({ type: "turn_complete" });
              }
            },
            onerror: (err: any) => {
              console.error("[live] Gemini Live error:", err?.message || err);
              safeSend({
                type: "error",
                message: err?.message || "Gemini Live audio stream encountered an error.",
              });
            },
            onclose: () => {
              safeSend({ type: "closed" });
              if (ws.readyState === WebSocket.OPEN) ws.close();
            },
          },
        });

        try {
          await db.insert(aiUsageLogs).values({
            userId: user.id,
            workspaceId: String(workspaceId || "personal").slice(0, 80),
            provider: "gemini",
            model: LIVE_MODEL,
            promptChars: compactCtx.length,
          });
        } catch (logErr) {
          console.warn("[live] usage log failed:", logErr);
        }
      } catch (err: any) {
        console.error("[live] Failed to connect to Gemini Live:", err?.message || err);
        safeSend({
          type: "error",
          message: err?.message || "Unable to connect to Gemini Live voice service.",
        });
        if (ws.readyState === WebSocket.OPEN) ws.close(1011, "Live connect failed");
      }
    };

    const autoStartTimer = setTimeout(() => {
      if (!started && !closed) {
        void startLiveSession("personal", {});
      }
    }, 1500);

    ws.on("message", async (raw) => {
      let msg: any;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (msg.type === "setup") {
        clearTimeout(autoStartTimer);
        await startLiveSession(
          typeof msg.workspaceId === "string" ? msg.workspaceId : "personal",
          msg.context ?? {}
        );
        return;
      }

      if (!session) return;

      if (msg.type === "audio" && typeof msg.data === "string" && msg.data.length > 0) {
        try {
          session.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: "audio/pcm;rate=16000",
            },
          });
        } catch (err) {
          console.warn("[live] sendRealtimeInput failed:", err);
        }
      } else if (msg.type === "text" && typeof msg.text === "string" && msg.text.trim()) {
        try {
          session.sendClientContent({
            turns: [{ role: "user", parts: [{ text: msg.text.trim().slice(0, 1000) }] }],
            turnComplete: true,
          });
        } catch (err) {
          console.warn("[live] sendClientContent failed:", err);
        }
      }
    });

    ws.on("close", () => {
      clearTimeout(autoStartTimer);
      cleanup();
    });

    ws.on("error", () => {
      clearTimeout(autoStartTimer);
      cleanup();
    });
  });

  return wss;
}
