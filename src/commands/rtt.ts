import { buildTextEditPayload, buildTextReplyPayload, normalizeNoticeText } from "../ui/renderers.js";
import { sendReply } from "../ui/transport.js";

import type { Context } from "../core/context.js";
import type { Client } from "discord.js";

const RTT_PROBE_COUNT = 5;
const RTT_TIMEOUT_MS = 5_000;
const GATEWAY_PROBE_URL = "wss://gateway.discord.gg/?v=10&encoding=json";

/**
 * `rtt`
 * Measures true round-trip latency to Discord's gateway by opening 5 fresh
 * WebSocket connections and timing each initial Hello frame.
 */
export async function rtt(client: Client, ctx: Context): Promise<void> {
  let output = `${normalizeNoticeText(ctx.builder, "[ Enjin ] Calculating round-trip time...")}\n`;
  const statusMsg = await sendReply(ctx, buildTextReplyPayload(ctx.builder, "Gateway RTT", output));

  const latencies: number[] = [];

  for (let i = 0; i < RTT_PROBE_COUNT; i++) {
    const latency = await measureGatewayRTT();
    if (latency !== null) {
      latencies.push(latency);
      output += `\nReading ${i + 1}: ${latency}ms`;
    } else {
      output += `\nReading ${i + 1}: Failed`;
    }
  }

  if (latencies.length === 0) {
    await statusMsg
      .edit(buildTextEditPayload(ctx.builder, "Gateway RTT", `${output}\n\nAll readings failed.`))
      .catch(() => {});
    return;
  }

  const avg = latencies.reduce((a, b) => a + b, 0) / latencies.length;
  const variance = latencies.reduce((sum, val) => sum + (val - avg) ** 2, 0) / latencies.length;
  const stdDev = Math.sqrt(variance);

  output += `\n\nAverage Gateway RTT: ${avg.toFixed(2)}ms ± ${stdDev.toFixed(2)}ms`;
  output += `\nClient WS Ping: ${client.ws.ping >= 0 ? `${client.ws.ping}ms` : "N/A"}`;

  await statusMsg.edit(buildTextEditPayload(ctx.builder, "Gateway RTT", output)).catch(() => {});
}

function measureGatewayRTT(): Promise<number | null> {
  return new Promise((resolve) => {
    const ws = new WebSocket(GATEWAY_PROBE_URL);
    const start = performance.now();
    let settled = false;

    const finish = (value: number | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      ws.removeEventListener("message", onMessage);
      ws.removeEventListener("error", onError);
      try {
        ws.close();
      } catch {
        // Ignore close errors if the socket was not yet open.
      }
      resolve(value);
    };

    const onMessage = (): void => finish(Math.round(performance.now() - start));
    const onError = (): void => finish(null);
    const timeout = setTimeout(() => finish(null), RTT_TIMEOUT_MS);

    ws.addEventListener("message", onMessage, { once: true });
    ws.addEventListener("error", onError);
  });
}
