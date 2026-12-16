import { replyNotice } from "../utils/ui.js";
import { sanitize } from "../utils/sanitize.js";
import { CodeBlock } from "../utils/codeBlock.js";
import { Paginator } from "../utils/paginator.js";
import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";

import type { Client } from "discord.js";
import type { Context } from "../interface/Context.js";

// A command is force stopped after 60 seconds so it can't run forever.
const HARD_TIMEOUT = 60_000;

/**
 * `shell <command>`  (aliases: sh, bash, zsh, ps, powershell, exec)
 * Runs a command in your default shell and streams the output into a message
 * that updates live. Press Stop to kill it.
 *
 * Uses `process.env.SHELL`, or PowerShell on Windows (falling back to `/bin/sh` on POSIX).
 */
export const shell = async (client: Client, ctx: Context, rawCode: string | undefined) => {
  const { message } = ctx;

  if (!rawCode?.trim()) {
    await replyNotice(message, ctx.builder, "[ Enjin ] Missing command.");
    return;
  }

  const isWin = process.platform === "win32";
  const shellPath = isWin ? process.env.SHELL || "powershell" : process.env.SHELL || "/bin/sh";
  const isPowerShell = /(?:^|[/\\])(powershell|pwsh)(?:\.exe)?$/i.test(shellPath);

  const parsed = CodeBlock.parse(rawCode);
  const code = (parsed?.content ?? rawCode).trim();
  if (!code) {
    await replyNotice(message, ctx.builder, "[ Enjin ] Missing command.");
    return;
  }

  let proc: ChildProcessWithoutNullStreams | null = null;

  // Streaming paginator: redacts secrets/token and lets Stop kill the process.
  const paginator = new Paginator(
    message,
    undefined,
    "sh",
    1900,
    () => kill(proc),
    600000,
    (text) => sanitize(text, ctx.secrets, client.token),
    ctx.builder ?? "legacy"
  );
  await paginator.init();

  paginator.append(`$ ${code}\n`);

  proc = spawn(shellPath, isPowerShell ? ["-NoProfile", "-NonInteractive", "-Command", code] : ["-c", code], {
    stdio: "pipe",
  });

  // Safety net, see HARD_TIMEOUT.
  const timeout = setTimeout(() => {
    kill(proc);
  }, HARD_TIMEOUT);

  proc.stdout.on("data", (d: Buffer) => {
    paginator.append(d.toString());
  });

  // Errors are tagged so they stand out from normal output.
  proc.stderr.on("data", (d: Buffer) => {
    paginator.append(`[stderr] ${d.toString()}`);
  });

  // Normal end: show the exit code and remove the Stop button.
  proc.on("close", (exitCode) => {
    clearTimeout(timeout);
    paginator.append(`\n[status] process exited with code ${exitCode}`);
    paginator.markProcessKilled();
  });

  // The process could not even start (shell not found, etc).
  proc.on("error", (err) => {
    clearTimeout(timeout);
    paginator.append(`\n[error]\n${String(err)}`);
    paginator.markProcessKilled();
  });
};

/** Stops the process tree cleanly on both Windows and POSIX. */
function kill(proc: ChildProcessWithoutNullStreams | null) {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;

  if (process.platform === "win32" && proc.pid) {
    spawn("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    proc.kill("SIGTERM");
  }
}
