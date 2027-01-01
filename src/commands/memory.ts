import os from "node:os";
import v8 from "node:v8";
import { InfoReport } from "../reports/InfoReport.js";
import { sendReport } from "../ui/responder.js";
import { bytes, num, percent, yn } from "../utils/format.js";

import type { Context } from "../core/context.js";
import type { Client } from "discord.js";

function hasManualGc(): boolean {
  return "gc" in globalThis && typeof (globalThis as { gc?: unknown }).gc === "function";
}

function buildMemoryReport(client: Client): InfoReport {
  const mem = process.memoryUsage();
  const heap = v8.getHeapStatistics();
  const code = v8.getHeapCodeStatistics();
  const spaces = v8.getHeapSpaceStatistics();
  const usage = process.resourceUsage();

  const systemTotal = os.totalmem();
  const systemFree = os.freemem();
  const systemUsed = systemTotal - systemFree;
  const native = Math.max(0, mem.rss - mem.heapTotal - mem.external);
  const limit = process.constrainedMemory?.() ?? 0;
  const available = process.availableMemory?.();

  const report = new InfoReport(`Memory Report (PID ${process.pid})`)
    .section("Process Memory")
    .field("RSS (resident)", `${bytes(mem.rss)} (${num(mem.rss)} bytes)`)
    .field("Peak RSS", bytes(usage.maxRSS * 1024))
    .field("Heap Total", bytes(mem.heapTotal))
    .field("Heap Used", `${bytes(mem.heapUsed)} (${percent(mem.heapUsed, mem.heapTotal)} of heap total)`)
    .field("Heap Free", bytes(mem.heapTotal - mem.heapUsed))
    .field("External", bytes(mem.external))
    .field("Array Buffers", `${bytes(mem.arrayBuffers)} (inside External)`)
    .field("Native / Other", `${bytes(native)} (RSS - heap - external)`)
    .field("Share Of System RAM", percent(mem.rss, systemTotal))
    .section("V8 Heap Limits")
    .field("Heap Size Limit", bytes(heap.heap_size_limit))
    .field("Used Of Limit", percent(heap.used_heap_size, heap.heap_size_limit))
    .field("Total Heap Size", bytes(heap.total_heap_size))
    .field("Used Heap Size", bytes(heap.used_heap_size))
    .field("Available Heap", bytes(heap.total_available_size))
    .field("Physical Heap", bytes(heap.total_physical_size))
    .field("Executable Heap", bytes(heap.total_heap_size_executable))
    .field("Malloced Memory", bytes(heap.malloced_memory))
    .field("Peak Malloced", bytes(heap.peak_malloced_memory))
    .field("External Memory", bytes(heap.external_memory))
    .field("Global Handles", `${bytes(heap.used_global_handles_size)} / ${bytes(heap.total_global_handles_size)}`)
    .field("Native Contexts", num(heap.number_of_native_contexts))
    .field("Detached Contexts", num(heap.number_of_detached_contexts))
    .field("Zap Garbage", yn(Boolean(heap.does_zap_garbage)));

  report.section("Heap Spaces");
  for (const space of spaces) {
    report.field(
      space.space_name,
      `${bytes(space.space_used_size)} / ${bytes(space.space_size)} (${percent(space.space_used_size, space.space_size)}) | free ${bytes(space.space_available_size)} | physical ${bytes(space.physical_space_size)}`
    );
  }

  report
    .section("Compiled Code")
    .field("Code + Metadata", bytes(code.code_and_metadata_size))
    .field("Bytecode + Metadata", bytes(code.bytecode_and_metadata_size))
    .field("External Script Source", bytes(code.external_script_source_size))
    .section("System Memory")
    .field("Total", bytes(systemTotal))
    .field("Used", `${bytes(systemUsed)} (${percent(systemUsed, systemTotal)})`)
    .field("Free", `${bytes(systemFree)} (${percent(systemFree, systemTotal)})`)
    .field("Available To Process", available !== undefined ? bytes(available) : "N/A (Node < 22)")
    .field("Container Limit", limit > 0 ? `${bytes(limit)} (RSS uses ${percent(mem.rss, limit)})` : "None")
    .field(
      "Load Average (1/5/15m)",
      os
        .loadavg()
        .map((n) => n.toFixed(2))
        .join(" / ")
    )
    .section("OS Level Counters")
    .field("Minor Page Faults", num(usage.minorPageFault))
    .field("Major Page Faults", num(usage.majorPageFault))
    .field("Swapped Out", num(usage.swappedOut))
    .field("Shared Memory", bytes(usage.sharedMemorySize * 1024))
    .field("FS Reads / Writes", `${num(usage.fsRead)} / ${num(usage.fsWrite)}`)
    .field(
      "Context Switches",
      `${num(usage.voluntaryContextSwitches)} voluntary / ${num(usage.involuntaryContextSwitches)} forced`
    )
    .section("Notes")
    .field("Manual GC Available", yn(hasManualGc()))
    .field("Scope", client.shard ? `This shard only (ids: ${client.shard.ids.join(", ")})` : "This process only");

  return report;
}

/**
 * `memory` (alias: `mem`)
 * Generates a detailed RSS, V8 heap, heap space, and OS memory report with live Refresh.
 */
export async function memory(client: Client, ctx: Context): Promise<void> {
  const report = buildMemoryReport(client);
  await sendReport(ctx, report, client.token, {
    onRefresh: () => buildMemoryReport(client),
  });
}
