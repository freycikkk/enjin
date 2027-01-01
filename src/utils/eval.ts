import { parseCodeBlock } from "./codeBlock.js";

import type { Context } from "../core/context.js";
import type { Client, Message } from "discord.js";

export interface EvalFlags {
  code: string;
  depth?: number;
  json: boolean;
  silent: boolean;
  file: boolean;
}

export interface ParsedEvalInput extends EvalFlags {
  /** Unwrapped, trimmed code ready for execution (empty string if missing). */
  readonly body: string;
}

const MAX_EVAL_DEPTH = 20;
const LEADING_FLAG_PATTERN = /^(--[^\s]+)(?:\s+([\s\S]*))?$/;
const DEPTH_FLAG_PATTERN = /^--depth=(\d+)$/;

/**
 * Parses leading Enjin eval flags (`--depth=N`, `--json`, `--silent`, `--file`)
 * without touching anything inside the code body itself.
 */
export function parseEvalFlags(rawInput: string): EvalFlags {
  let rest = rawInput.trimStart();
  let depth: number | undefined;
  let json = false;
  let silent = false;
  let file = false;

  while (rest.startsWith("--")) {
    const match = rest.match(LEADING_FLAG_PATTERN);
    if (!match) break;

    const flag = match[1] ?? "";
    const remaining = match[2] ?? "";

    if (flag === "--json") {
      json = true;
      rest = remaining.trimStart();
      continue;
    }

    if (flag === "--silent") {
      silent = true;
      rest = remaining.trimStart();
      continue;
    }

    if (flag === "--file") {
      file = true;
      rest = remaining.trimStart();
      continue;
    }

    const depthMatch = flag.match(DEPTH_FLAG_PATTERN);
    if (depthMatch) {
      const parsed = Number(depthMatch[1]);
      if (Number.isFinite(parsed)) {
        depth = Math.max(0, Math.min(MAX_EVAL_DEPTH, Math.floor(parsed)));
      }
      rest = remaining.trimStart();
      continue;
    }

    break;
  }

  const out: EvalFlags = { code: rest, json, silent, file };
  if (depth !== undefined) out.depth = depth;
  return out;
}

/** Parses leading eval flags and unwraps a single fenced markdown code block if present. */
export function parseEvalInput(rawInput: string): ParsedEvalInput {
  const flags = parseEvalFlags(rawInput);
  const block = parseCodeBlock(flags.code);
  const body = (block?.content ?? flags.code).trim();
  return { ...flags, body };
}

/**
 * Executes JavaScript directly in a tight lexical scope containing `client`,
 * `ctx`, and `message` so owner eval snippets can reference all three directly.
 */
export async function runDirectEval(
  client: Client,
  ctx: Context,
  message: Message | undefined,
  code: string
): Promise<unknown> {
  // Keep `client`, `ctx`, and `message` referenced in lexical scope for eval code.
  void client;
  void ctx;
  void message;
  return await eval(code);
}

/**
 * Compiles and executes JavaScript inside an async IIFE, exposing `client`,
 * `ctx`, and `message` in lexical scope. Single expressions are auto-returned;
 * multi-statement snippets fall back to explicit `return` semantics.
 */
export async function runIifeEval(
  client: Client,
  ctx: Context,
  message: Message | undefined,
  code: string
): Promise<unknown> {
  void client;
  void ctx;
  void message;

  let fn: () => Promise<unknown>;
  try {
    fn = eval(`(async () => {\nreturn (\n${code}\n);\n})`);
  } catch (err: unknown) {
    if (!(err instanceof SyntaxError)) throw err;
    fn = eval(`(async () => {\n${code}\n})`);
  }

  return await fn();
}
