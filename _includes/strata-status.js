import { channel } from "node:diagnostics_channel";
import { createRequire } from "node:module";
import { basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { wrapTextWithAnsi, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

// Display only. Read the local router and the engine it already has running.
const local = url => url.protocol === "http:" &&
  ["127.0.0.1", "localhost"].includes(url.hostname) && !url.username && !url.password;

async function read(base, path) {
  const url = new URL(path, base);
  if (!local(url)) throw new Error("Local endpoints only");
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(1200) });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

const line = (...parts) => parts.filter(Boolean).join(" · ");
const rate = n => Number.isFinite(n) && n > 0 && n.toFixed(1) + " tok/s";
const gib = n => (n / 2 ** 30).toFixed(1);

function card(g) {
  const load = Number.isFinite(g.util) ? g.util + "%" : "";
  const memory = Number.isFinite(g.mem_used) && g.mem_total > 0 &&
    gib(g.mem_used) + "/" + Math.round(g.mem_total / 2 ** 30) + " GiB";
  return ["GPU" + g.index, load, memory].filter(Boolean).join(" ");
}

function progress(live) {
  if (live.state === "reading") {
    const total = live.prompt_total ?? live.prompt_tokens;
    return line("Reading", total && (live.prompt_read ?? "…") + "/" + total,
      live.reused && live.reused + " cached", rate(live.prefill_tok_s_mean));
  }
  if (live.state === "generating") {
    return line(live.phase === "thinking" ? "Thinking" : "Generating",
      rate(live.tok_s), live.generated + " tokens", live.elapsed_s + " s");
  }
  return live.state;
}

async function snapshot(model, run) {
  const active = run.active;
  const { running } = await read(model.baseUrl, "/running");
  const server = running.find(r => r.model === model.id);
  if (server?.state !== "ready") {
    const elapsed = run.active && Math.max(0, Math.floor(Date.now() / 1000 - run.start)) + " s";
    const phase = server?.state === "starting" ? "Starting · waiting for Strata" :
      server?.state || (run.active ? "Waiting for llama-swap" : "Not loaded");
    return [line(phase, elapsed)];
  }

  const { live, hardware, requests } = await read(server.proxy, "/metrics");
  const cpu = Number.isFinite(hardware?.cpu) && "CPU " + Math.round(hardware.cpu) + "%";
  const usage = line(cpu, ...(hardware?.gpus ?? []).map(card));
  const last = requests?.[0];
  if (!active && run.start && !run.summary && last?.time >= run.start) {
    const first = last.first_engine_token_s;
    run.summary = line(rate(last.decode_tok_s), last.output_tokens + " tokens",
      last.reused && last.reused + " cached",
      Number.isFinite(first) && "first token " + first.toFixed(2) + " s");
  }
  return [run.active ? progress(live) : run.summary || "Ready", usage];
}

// Keep both ends visible and shorten the left side in a narrow terminal.
function row(width, left, right) {
  const room = width - visibleWidth(right);
  if (room < 2) return truncateToWidth(right, width);
  const text = truncateToWidth(left, room - 1);
  return text + " ".repeat(room - visibleWidth(text)) + right;
}

// The local foreground child runs in the same Node process as its parent.
// pi-subagents 0.90.0 stores its session under <run id>/run-0/session.jsonl.
const bus = channel("strata.child.v1");
function sendChildEvents(pi) {
  let id;
  pi.on("session_start", (_, ctx) => {
    const file = ctx.sessionManager.getSessionFile();
    if (file && ctx.mode !== "tui") id = basename(dirname(dirname(file)));
  });
  function send(ctx, data) {
    if (id && bus.hasSubscribers && ctx.model?.provider === "strata") {
      bus.publish({ id, model: ctx.model, effort: pi.getThinkingLevel(), ...data });
    }
  }
  pi.on("agent_start", (_, ctx) => send(ctx, { type: "start" }));
  pi.on("message_update", ({ assistantMessageEvent: e }, ctx) => {
    if (e.type === "thinking_delta" || e.type === "text_delta")
      send(ctx, { type: e.type, text: e.delta });
  });
  pi.on("tool_execution_start", (e, ctx) => {
    // Name common test runners without echoing shell arguments or credentials.
    const cmd = e.args?.command || "";
    const test = cmd.match(/(?:^|[;&|]\s*)(?:\w+=\S+\s+)*(?:uv run (?:--\S+ )*)?(?:python3? -m )?(pytest|unittest|npm test|node --test|cargo test|go test)\b/);
    const name = e.toolName === "bash" && test ? test[1] : e.toolName;
    send(ctx, { type: "tool", key: e.toolCallId, name,
      text: name + (e.toolName !== "bash" && e.args?.path ? " " + e.args.path : "") });
  });
  for (const event of ["tool_execution_update", "tool_execution_end"]) {
    pi.on(event, (e, ctx) => {
      const result = e.partialResult ?? e.result;
      const text = e.toolName === "bash" && Array.isArray(result?.content)
        ? result.content.filter(x => x.type === "text").map(x => x.text).join("\n").slice(-2000) : "";
      send(ctx, { type: "output", key: e.toolCallId, text, failed: e.isError,
        done: event === "tool_execution_end" });
    });
  }
}

const clean = text => String(text ?? "").replace(/\t/g, "  ")
  .replace(/[\p{Cf}\x00-\x09\x0b-\x1f\x7f-\x9f]/gu, "");
function elapsed(start) {
  const s = Math.floor((Date.now() - start) / 1000);
  return s < 60 ? s + "s" : Math.floor(s / 60) + "m " + String(s % 60).padStart(2, "0") + "s";
}

function record(child, e) {
  const { blocks, tools } = child;
  if (e.type === "start") return;
  const text = clean(e.text);
  if (e.type === "tool") {
    const block = { type: "tool", text, name: e.name, start: Date.now() };
    blocks.push(block);
    tools.set(e.key, block);
  } else if (e.type === "output") {
    const block = tools.get(e.key);
    if (!block) return;
    if (text) block.output = text;
    if (e.done) {
      block.end = line(e.failed ? "error" : "done", elapsed(block.start));
      tools.delete(e.key);
    }
  } else if (blocks.at(-1)?.type === e.type) {
    blocks.at(-1).text += text;
  } else {
    blocks.push({ type: e.type, text });
  }
  // Bound the live view independently of the child's own transcript.
  const last = blocks.at(-1);
  if (last.text.length > 65536) last.text = last.text.slice(-65536);
  let size = 0;
  for (let i = blocks.length - 1; i >= 0; i--) {
    size += blocks[i].text.length + (blocks[i].output?.length || 0);
    if (size > 65536 || blocks.length - i > 256) {
      blocks.splice(0, i + 1);
      child.trimmed = true;
      break;
    }
  }
}

function transcript(child, expanded, theme, pi) {
  let cache, key;
  return {
    invalidate() { cache = undefined; },
    render(width) {
      if (!child.blocks) { cache = undefined; return []; }
      const hidden = pi.getSettings().hideThinkingBlock;
      const stamp = [width, hidden, child.end, child.version, child.tools.size && Math.floor(Date.now() / 1000)].join("/");
      if (cache && key === stamp) return cache;
      const lines = [];
      const tag = truncateToWidth("[" + child.role + "] ", Math.max(0, width - 2));
      const room = Math.max(1, width - visibleWidth(tag));
      function add(text, color, italic = false) {
        for (const part of wrapTextWithAnsi(text.trim(), room)) {
          if (part.trim()) lines.push(theme.fg("accent", tag) + theme.fg(color, italic ? theme.italic(part) : part));
        }
      }
      if (!child.end || expanded) {
        if (child.trimmed) add("Earlier output omitted", "muted");
        for (const b of child.blocks) {
          if (b.type === "thinking_delta") {
            if (!hidden) add(b.text, "muted", true);
          } else if (b.type === "tool") {
            add(line(b.text, b.end || elapsed(b.start)), "warning");
            if (b.output) add(expanded ? b.output : b.output.trim().split("\n").slice(-2).join("\n"), "dim");
          } else add(b.text, "text");
        }
      }
      if (child.end) add(line(child.end, !expanded && "Ctrl+O for details"), "muted");
      else if (!lines.length) add(child.blocks.length ? "Thinking" : "Starting", "muted");
      key = stamp;
      cache = lines;
      return lines;
    }
  };
}

export default function (pi) {
  let current;
  sendChildEvents(pi);
  const runs = new Map();
  let child, registration, paint;
  function receive(e) {
    if (!child || e.id !== child.id || !current) return;
    const changed = child.model?.id !== e.model.id;
    child.model = e.model;
    child.effort = e.effort;
    record(child, e);
    if (changed) current.refresh();
    if (!paint) paint = setTimeout(() => {
      paint = undefined;
      if (child) child.version++;
      current?.redraw?.();
    }, 100);
  }
  pi.registerEntryRenderer("strata-child", (entry, { expanded }, theme) => {
    const item = runs.get(entry.data?.id);
    if (item) return transcript(item, expanded, theme, pi);
  });
  pi.events.on("task:subagent:lifecycle", e => {
    if (e.mode !== "foreground" || !registration) return;
    if (e.status === "started") {
      if (!current) return;
      child = { id: e.id, role: clean(e.agent), blocks: [], tools: new Map(), start: Date.now(), version: 0 };
      runs.set(e.id, child);
      if (runs.size > 8) {
        const oldest = runs.values().next().value;
        oldest.blocks = undefined;
        runs.delete(oldest.id);
      }
      pi.appendEntry("strata-child", { id: e.id });
    } else if (child?.id === e.id) {
      child.end = line(e.status, elapsed(child.start));
      for (const tool of child.tools.values()) tool.end = e.status;
      child.tools.clear();
      child = undefined;
    }
    current?.refresh();
  });
  pi.on("session_start", (_, ctx) => {
    if (ctx.mode !== "tui") return;
    const load = createRequire(new URL("../npm/package.json", import.meta.url));
    try {
      const { registerRequiredChildExtensions } = load("pi-subagents/required-child-extensions");
      registration = registerRequiredChildExtensions({
        sessionId: ctx.sessionManager.getSessionId(),
        extensions: [{ id: "strata-status", path: fileURLToPath(import.meta.url) }]
      });
      bus.subscribe(receive);
    } catch (error) {
      if (error.code !== "MODULE_NOT_FOUND") ctx.ui.notify(error.message, "warning");
    }
  });
  pi.on("session_shutdown", () => {
    bus.unsubscribe(receive);
    registration?.dispose();
    registration = child = undefined;
    runs.clear();
    clearTimeout(paint);
    paint = undefined;
  });

  function clear() {
    if (!current) return;
    clearTimeout(current.timer);
    current.ui.setFooter(undefined);
    current = undefined;
  }

  function watch(ctx, model, active = false) {
    clear();
    if (ctx.mode !== "tui" || model?.provider !== "strata") return;
    if (!URL.canParse(model.baseUrl) || !local(new URL(model.baseUrl))) return;
    const run = { ui: ctx.ui, start: active ? Date.now() / 1000 : 0, active };
    current = run;
    let status = "Waiting for model", usage = "", context = "";
    ctx.ui.setFooter((tui, theme, data) => {
      run.redraw = () => tui.requestRender();
      return {
        invalidate() {},
        render(width) {
          const auto = pi.getSettings().compaction?.enabled === false ? "" : " (auto)";
          const name = child ? line(child.model?.name, child.effort) : line(model.name, pi.getThinkingLevel());
          const tool = child?.tools.values().next().value;
          const activity = tool ? line("Running " + tool.name, elapsed(tool.start)) : status;
          const other = [...data.getExtensionStatuses().values()].join(" ").replace(/[\r\n]/g, " ");
          const meter = (child ? "Parent " : "") + context + auto;
          const room = Math.max(0, width - visibleWidth(meter) - 1);
          const stats = truncateToWidth(usage || other, room);
          return [row(width, line(child && "[" + child.role + "]", activity), theme.fg("accent", name)),
            row(width, meter, theme.fg("muted", stats))];
        },
      };
    });

    let revision = 0;
    async function refresh() {
      clearTimeout(run.timer);
      const ticket = ++revision;
      const wasActive = run.active;
      const rows = child && !child.model ? ["Starting"] :
        await snapshot(child?.model || model, child ? { active: true, start: child.start / 1000 } : run)
          .catch(() => ["Strata metrics unavailable"]);
      if (ticket !== revision || run !== current || run.active !== wasActive) return;
      const info = ctx.getContextUsage();
      const size = info?.contextWindow ?? model.contextWindow;
      context = (info?.percent == null ? "?" : info.percent.toFixed(1) + "%") +
        "/" + Math.round(size / 1000) + "k";
      [status, usage = ""] = rows;
      run.redraw?.();
      run.timer = setTimeout(refresh, child || run.active ? 1000 : 5000);
    }

    run.refresh = refresh;
    run.finish = () => {
      clearTimeout(run.timer);
      run.active = false;
      void refresh();
    };
    void refresh();
  }

  pi.on("session_start", (_, ctx) => watch(ctx, ctx.model));
  pi.on("model_select", (event, ctx) => watch(ctx, event.model));
  pi.on("agent_start", (_, ctx) => watch(ctx, ctx.model, true));
  pi.on("agent_settled", () => current?.finish());
  pi.on("session_shutdown", clear);
}
