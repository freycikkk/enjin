import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import { createSanitizer } from "../security/sanitizer.js";
import { DEFAULT_IDLE_TIMEOUT_MS, DEFAULT_PAGE_SIZE } from "../ui/constants.js";
import { Paginator } from "../ui/paginator.js";
import { replyNotice } from "../ui/transport.js";
import { parseCodeBlock } from "../utils/codeBlock.js";

import type { Context } from "../core/context.js";
import type { Client } from "discord.js";

const HARD_TIMEOUT_MS = 60_000;
const KILL_ESCALATION_MS = 2_000;

function resolveShellInvocation(command: string): { shellPath: string; args: string[]; isWin: boolean } {
  const isWin = process.platform === "win32";
  const shellPath = isWin ? process.env["SHELL"] || "powershell" : process.env["SHELL"] || "/bin/sh";
  const isPowerShell = /(?:^|[/\\])(powershell|pwsh)(?:\.exe)?$/i.test(shellPath);
  const isCmd = /(?:^|[/\\])cmd(?:\.exe)?$/i.test(shellPath);

  if (isPowerShell) {
    return { shellPath, args: ["-NoProfile", "-NonInteractive", "-Command", command], isWin };
  }
  if (isCmd) {
    return { shellPath, args: ["/d", "/s", "/c", command], isWin };
  }
  return { shellPath, args: ["-c", command], isWin };
}

function createLinePrefixer(prefix: string, emit: (text: string) => void): (chunk: string) => void {
  let atLineStart = true;

  return (chunk: string): void => {
    if (!chunk) return;
    let out = "";
    for (let i = 0; i < chunk.length; i++) {
      const ch = chunk[i] ?? "";
      if (atLineStart) {
        out += prefix;
        atLineStart = false;
      }
      out += ch;
      if (ch === "\n") {
        atLineStart = true;
      }
    }
    emit(out);
  };
}

/** Terminates the spawned process tree cleanly on Windows and POSIX, with SIGKILL escalation. */
function killProcessTree(proc: ChildProcessWithoutNullStreams | null, isWin: boolean): void {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;

  if (isWin && proc.pid !== undefined) {
    const killer = spawn("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
    killer.once("error", () => {
      try {
        proc.kill("SIGKILL");
      } catch {
        // Process already exited.
      }
    });
    return;
  }

  const sendSignal = (signal: NodeJS.Signals): void => {
    if (proc.exitCode !== null || proc.signalCode !== null) return;
    try {
      if (proc.pid !== undefined) {
        process.kill(-proc.pid, signal);
      } else {
        proc.kill(signal);
      }
    } catch {
      try {
        proc.kill(signal);
      } catch {
        // Process already exited.
      }
    }
  };

  sendSignal("SIGTERM");

  const escalation = setTimeout(() => {
    sendSignal("SIGKILL");
  }, KILL_ESCALATION_MS);
  escalation.unref();
}

/**
 * `shell <command>` (aliases: sh, bash, zsh, ps, powershell, exec)
 * Executes a shell command and streams sanitized output into a live-updating paginator.
 */
export async function shell(client: Client, ctx: Context, rawCode: string | undefined): Promise<void> {
  if (!rawCode?.trim()) {
    await replyNotice(ctx, "[ Enjin ] Missing command.");
    return;
  }

  const block = parseCodeBlock(rawCode);
  const code = (block?.content ?? rawCode).trim();
  if (!code) {
    await replyNotice(ctx, "[ Enjin ] Missing command.");
    return;
  }

  const { shellPath, args, isWin } = resolveShellInvocation(code);
  const redact = createSanitizer(ctx.secrets, client.token);
  let proc: ChildProcessWithoutNullStreams | null = null;

  const paginator = new Paginator({
    ctx,
    mode: "streaming",
    lang: "sh",
    limit: DEFAULT_PAGE_SIZE,
    idleTimeoutMs: DEFAULT_IDLE_TIMEOUT_MS,
    sanitizer: redact,
    killProcess: () => killProcessTree(proc, isWin),
  });
  await paginator.init();

  paginator.append(`$ ${code}\n`);

  const stdoutDecoder = new StringDecoder("utf8");
  const stderrDecoder = new StringDecoder("utf8");
  const writeStderr = createLinePrefixer("[stderr] ", (text) => paginator.append(text));

  proc = spawn(shellPath, args, {
    stdio: "pipe",
    detached: !isWin,
  });

  const timeout = setTimeout(() => {
    killProcessTree(proc, isWin);
  }, HARD_TIMEOUT_MS);

  proc.stdout.on("data", (chunk: Buffer) => {
    paginator.append(stdoutDecoder.write(chunk));
  });

  proc.stderr.on("data", (chunk: Buffer) => {
    writeStderr(stderrDecoder.write(chunk));
  });

  proc.once("close", (exitCode) => {
    clearTimeout(timeout);
    const tailOut = stdoutDecoder.end();
    const tailErr = stderrDecoder.end();
    if (tailOut) paginator.append(tailOut);
    if (tailErr) writeStderr(tailErr);
    paginator.append(`\n[status] process exited with code ${exitCode}`);
    paginator.markProcessKilled();
  });

  proc.once("error", (err) => {
    clearTimeout(timeout);
    paginator.append(`\n[error]\n${String(err)}`);
    paginator.markProcessKilled();
  });
}
