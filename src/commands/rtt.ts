import { buildTextEditPayload, buildTextReplyPayload } from "../utils/ui.js";

import type { Client } from "discord.js";
import type { Context } from "../interface/Context.js";

/**
 * `rtt`
 * Measures the real round-trip time to Discord's gateway by opening a fresh
 * connection 5 times and timing how long the first message takes.
 * This is more honest than `client.ws.ping`, which is only the heartbeat latency.
 */
export const rtt = async (client: Client, ctx: Context) => {
  const { message } = ctx;
  const builder = ctx.builder ?? "legacy";
  const prefix = builder === "legacy" ? "[ Enjin ] " : "";

  let output = `${prefix}Calculating round-trip time...\n`;
  const statusMsg = await message.reply(buildTextReplyPayload(builder, "Gateway RTT", output));

  // Only successful readings go here, failed ones are skipped in the average.
  const latencies: number[] = [];

  for (let i = 0; i <= 4; i++) {
    const latency = await measureGatewayRTT();

    if (latency !== null) {
      latencies.push(latency);
      output += `\nReading ${i + 1}: ${latency}ms`;
    } else {
      output += `\nReading ${i + 1}: Failed`;
    }
  }

  if (!latencies.length) {
    await statusMsg.edit(buildTextEditPayload(builder, "Gateway RTT", `${output}\n\nAll readings failed.`));
    return;
  }

  // Average and standard deviation (how much the readings jump around).
  const avg = latencies.reduce((a, b) => a + b, 0) / latencies.length;

  const stdDev = Math.sqrt(latencies.reduce((s, v) => s + Math.pow(v - avg, 2), 0) / latencies.length);

  output += `\n\nAverage Gateway RTT: ${avg.toFixed(2)}ms ± ${stdDev.toFixed(2)}ms`;
  output += `\nClient WS Ping: ${client.ws.ping >= 0 ? `${client.ws.ping}ms` : "N/A"}`;

  await statusMsg.edit(buildTextEditPayload(builder, "Gateway RTT", output));
};

/**
 * Opens a websocket to the gateway and resolves with the ms until Discord
 * sends its first message (the Hello). Resolves null on error or after 5 seconds.
 */
function measureGatewayRTT(): Promise<number | null> {
  return new Promise((resolve) => {
    const ws = new WebSocket("wss://gateway.discord.gg/?v=10&encoding=json");
    const start = performance.now();
    let settled = false;

    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      ws.removeEventListener("message", onMessage);
      try {
        ws.close();
      } catch {
        // Ignore close errors if the socket was not yet open.
      }
      resolve(value);
    };

    const onMessage = () => finish(Math.round(performance.now() - start));
    const onError = () => finish(null);

    const timeout = setTimeout(() => finish(null), 5_000);

    ws.addEventListener("message", onMessage, { once: true });
    ws.addEventListener("error", onError);
  });
}
