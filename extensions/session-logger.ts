/**
 * Session Logger — lightweight session activity logger.
 *
 * Hooks into pi lifecycle events and writes structured markdown logs
 * to `<project>/.pi/session-log/`. Captures:
 * - User prompts
 * - Assistant thinking blocks
 * - Tool calls with arguments and (truncated) results
 *
 * No LLM calls — pure text extraction, zero token cost.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { mkdirSync, appendFileSync } from "node:fs";
import { join } from "node:path";

const LOG_DIR = ".pi/session-log";
const MAX_TOOL_OUTPUT = 1000;

function ts(d: Date = new Date()): string {
  return d.toISOString().replace(/T/, " ").replace(/\.\d+/, "");
}

function escapeMd(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/`/g, "\\`");
}

function getThinkingBlocks(content: unknown): string[] {
  if (!Array.isArray(content)) return [];
  return content
    .filter((b: any) => b?.type === "thinking" && b.thinking)
    .map((b: any) => String(b.thinking));
}

function getTextBlocks(content: unknown): string[] {
  if (!Array.isArray(content)) return [];
  return content
    .filter((b: any) => b?.type === "text" && b.text)
    .map((b: any) => String(b.text));
}

function getToolCalls(content: unknown): any[] {
  if (!Array.isArray(content)) return [];
  return content.filter((b: any) => b?.type === "toolCall");
}

function formatToolResult(result: unknown): string {
  if (!result) return "";
  if (Array.isArray(result)) {
    const parts = result
      .filter((b: any) => b?.type === "text" && b.text)
      .map((b: any) => String(b.text));
    const text = parts.join("\n");
    return text.length > MAX_TOOL_OUTPUT
      ? text.slice(0, MAX_TOOL_OUTPUT) + "\n... [truncated, " + text.length + " chars total]"
      : text;
  }
  const text = typeof result === "string" ? result : JSON.stringify(result, null, 2);
  return text.length > MAX_TOOL_OUTPUT
    ? text.slice(0, MAX_TOOL_OUTPUT) + "... [truncated]"
    : text;
}

function appendLog(logFile: string, line: string): void {
  try {
    const dir = logFile.substring(0, logFile.lastIndexOf("/"));
    mkdirSync(dir, { recursive: true });
    appendFileSync(logFile, line + "\n");
  } catch (err: unknown) {
    console.error("[session-logger] write error:", err);
  }
}

export default function (pi: ExtensionAPI) {
  let cwd: string = "";
  let logFile: string = "";

  pi.on("session_start", async (_event, _ctx) => {
    cwd = process.cwd();
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    logFile = join(cwd, LOG_DIR, `${stamp}.md`);

    const header = [
      `# Session Log — ${ts()}`,
      ``,
      `**Directory:** \`${cwd}\``,
      ``,
      `---`,
      ``,
    ].join("\n");

    appendLog(logFile, header);
  });

  pi.on("before_agent_start", async (event, _ctx) => {
    const prompt = event.prompt || "(empty)";
    const entry = [
      ``,
      `## 💬 Prompt (${ts()})`,
      ``,
      escapeMd(prompt),
      ``,
    ].join("\n");
    appendLog(logFile, entry);
  });

  pi.on("message_end", async (event, _ctx) => {
    if (event.message?.role !== "assistant") return;
    const content = event.message.content;

    const thinking = getThinkingBlocks(content);
    const text = getTextBlocks(content);
    const toolCalls = getToolCalls(content);

    const parts: string[] = [];

    if (thinking.length > 0) {
      parts.push(`### 🧠 Thinking (${ts()})`);
      parts.push("```");
      parts.push(thinking.join("\n"));
      parts.push("```");
    }

    if (text.length > 0) {
      parts.push(`### 📝 Response (${ts()})`);
      parts.push(text.join("\n"));
    }

    if (toolCalls.length > 0) {
      parts.push(`### 🔧 Tool Calls (${ts()})`);
      for (const tc of toolCalls) {
        const args = typeof tc.arguments === "string"
          ? tc.arguments
          : JSON.stringify(tc.arguments, null, 2);
        parts.push(`- \`${tc.name}\`: \`${escapeMd(args.slice(0, 300))}\``);
      }
    }

    if (parts.length > 0) {
      appendLog(logFile, "\n" + parts.join("\n") + "\n");
    }
  });

  pi.on("tool_execution_end", async (event, _ctx) => {
    const output = formatToolResult(event.result);
    const isError = event.isError ? " ⚠️ ERROR" : "";
    const argsSummary = JSON.stringify(event.args ?? {}, null, 2).slice(0, 200);

    const entry = [
      `### 🔧 ${event.toolName}${isError} (${ts()})`,
      ``,
      `**Args:** \`\`\`json`,
      escapeMd(argsSummary),
      `\`\`\``,
      ``,
    ];

    if (output && output.trim()) {
      entry.push(`**Output:**`);
      const outLines = output.split("\n");
      entry.push("```");
      entry.push(outLines.join("\n"));
      entry.push("```");
    }

    entry.push("");
    appendLog(logFile, entry.join("\n"));
  });

  pi.on("session_shutdown", async (event, _ctx) => {
    const footer = [
      ``,
      `---`,
      ``,
      `## Session Ended (${ts()})`,
      ``,
      `**Reason:** ${event.reason ?? "unknown"}`,
      ``,
    ].join("\n");
    appendLog(logFile, footer);
  });

  pi.registerCommand("session-log", {
    description: "Open the latest session log file",
    handler: async (_args, ctx) => {
      try {
        const logDir = join(cwd || process.cwd(), LOG_DIR);
        const { execSync } = await import("node:child_process");
        const files = execSync(
          `ls -1t "${logDir}" 2>/dev/null | head -5`
        )
          .toString()
          .trim()
          .split("\n")
          .filter(Boolean);

        if (files.length === 0) {
          ctx.ui.notify("No session logs found", "warning");
          return;
        }

        const latest = join(logDir, files[0]);
        ctx.ui.notify(`Latest log: ${latest}`, "info");

        const { readFileSync } = await import("node:fs");
        const content = readFileSync(latest, "utf-8");
        pi.appendEntry("assistant", content);
      } catch (err: unknown) {
        ctx.ui.notify(
          `Error: ${err instanceof Error ? err.message : String(err)}`,
          "error"
        );
      }
    },
  });
}
