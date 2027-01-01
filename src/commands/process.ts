import os from "node:os";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { setTimeout as delayMs } from "node:timers/promises";
import { Status } from "discord.js";
import { getShardInfo } from "../core/sharding.js";
import { InfoReport } from "../reports/InfoReport.js";
import { sendReport } from "../ui/responder.js";
import { readBool } from "../utils/access.js";
import { bytes, clip, date, duration, enumName, formatNsToMs, list, num, str, yn } from "../utils/format.js";

import type { Context } from "../core/context.js";
import type { Client } from "discord.js";

const WATCHED_EVENTS = [
  "uncaughtException",
  "unhandledRejection",
  "warning",
  "exit",
  "beforeExit",
  "SIGINT",
  "SIGTERM",
] as const;

const EVENT_LOOP_SAMPLE_MS = 250;
/** HDR histogram reports an empty minimum above 1e15 ns when no samples were recorded. */
const EMPTY_HISTOGRAM_SENTINEL = 1e15;

async function buildProcessReport(client: Client): Promise<InfoReport> {
  const info = getShardInfo(client);
  const delay = monitorEventLoopDelay({ resolution: 10 });
  const eluStart = performance.eventLoopUtilization();

  delay.enable();
  try {
    await delayMs(EVENT_LOOP_SAMPLE_MS);
  } finally {
    delay.disable();
  }
  const elu = performance.eventLoopUtilization(eluStart);

  const cpu = process.cpuUsage();
  const cpus = os.cpus();
  const uptimeMs = process.uptime() * 1000;
  const cpuTotalMs = (cpu.user + cpu.system) / 1000;

  const resources = process.getActiveResourcesInfo?.() ?? [];
  const resourceCounts = new Map<string, number>();
  for (const name of resources) {
    resourceCounts.set(name, (resourceCounts.get(name) ?? 0) + 1);
  }

  let userInfo: ReturnType<typeof os.userInfo> | null;
  try {
    userInfo = os.userInfo();
  } catch {
    userInfo = null;
  }

  const enabledFeatures = Object.keys(process.features ?? {}).filter((key) => readBool(process.features, key) === true);

  return new InfoReport(`Process Report (PID ${process.pid})`)
    .section("Identity")
    .field("PID", process.pid)
    .field("Parent PID", process.ppid)
    .field("Title", process.title)
    .field("Started", date(Date.now() - uptimeMs))
    .field("Uptime", duration(uptimeMs))
    .field("Exit Code", str(process.exitCode))
    .field("IPC Channel", yn(typeof process.send === "function"))
    .field("Running As", userInfo ? `${userInfo.username} (uid ${userInfo.uid}, gid ${userInfo.gid})` : "Unknown")
    .section("Runtime")
    .field("Node", process.version)
    .field("V8", process.versions.v8)
    .field("libuv", process.versions.uv)
    .field("OpenSSL", str(process.versions.openssl))
    .field("Module ABI", str(process.versions.modules))
    .field("Release", `${process.release.name}${process.release.lts ? ` (LTS ${process.release.lts})` : ""}`)
    .field("Features On", list(enabledFeatures))
    .field("Timezone", Intl.DateTimeFormat().resolvedOptions().timeZone)
    .field("Locale", Intl.DateTimeFormat().resolvedOptions().locale)
    .section("Platform")
    .field("OS", `${os.type()} ${os.release()}`)
    .field("Platform / Arch", `${process.platform} / ${process.arch}`)
    .field("CPU Model", str(cpus[0]?.model))
    .field("CPU Cores", cpus.length)
    .field("Machine Uptime", duration(os.uptime() * 1000))
    .field("TTY Attached", yn(Boolean(process.stdout.isTTY)))
    .section("CPU Usage")
    .field("User Time", `${(cpu.user / 1000).toFixed(1)} ms`)
    .field("System Time", `${(cpu.system / 1000).toFixed(1)} ms`)
    .field(
      "Average Load",
      uptimeMs > 0 ? `${((cpuTotalMs / uptimeMs) * 100).toFixed(2)}% of one core since start` : "N/A"
    )
    .section("Event Loop (250ms sample)")
    .field("Utilization", `${(elu.utilization * 100).toFixed(1)}%`)
    .field(
      "Delay Min / Mean",
      `${delay.min > EMPTY_HISTOGRAM_SENTINEL ? "N/A" : formatNsToMs(delay.min)} / ${formatNsToMs(delay.mean)}`
    )
    .field("Delay P50 / P99", `${formatNsToMs(delay.percentile(50))} / ${formatNsToMs(delay.percentile(99))}`)
    .field("Delay Max", formatNsToMs(delay.max))
    .section("Active Resources")
    .field("Total", resources.length)
    .field(
      "Breakdown",
      list(
        [...resourceCounts.entries()].map(([name, count]) => `${name} x${count}`),
        20
      )
    )
    .section("Event Listeners")
    .field("Counts", WATCHED_EVENTS.map((name) => `${name}: ${process.listenerCount(name)}`).join(" | "))
    .section("Launch")
    .field("Executable", process.execPath)
    .field("Script", str(process.argv[1]))
    .field("Arguments", clip(process.argv.slice(2).join(" ")))
    .field("Node Flags", list(process.execArgv))
    .field("Working Dir", process.cwd())
    .field("Env Variables", `${num(Object.keys(process.env).length)} set`)
    .field("NODE_ENV", str(process.env["NODE_ENV"]))
    .field("Debug Port", process.debugPort)
    .section("Discord Client")
    .field("Sharding", info.shardType)
    .field("Shard IDs", client.shard ? client.shard.ids.join(", ") : "N/A")
    .field("Ready", client.isReady() ? date(client.readyAt) : "Not ready")
    .field("WS Ping", client.ws.ping >= 0 ? `${client.ws.ping} ms` : "N/A")
    .field("WS Status", enumName(Status, client.ws.status))
    .field("WS Shards Held", client.ws.shards.size)
    .field("Process Memory (RSS)", bytes(process.memoryUsage.rss()));
}

/**
 * `process` (alias: `proc`)
 * Reports Node.js identity, runtime, CPU, event-loop health, handles, and client status.
 * Environment variable values are never printed — only their count and `NODE_ENV`.
 */
export async function processInfo(client: Client, ctx: Context): Promise<void> {
  const report = await buildProcessReport(client);
  await sendReport(ctx, report, client.token, {
    onRefresh: () => buildProcessReport(client),
  });
}
