import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DesktopHostAdapter, DesktopOptions } from "../src/index.ts";

type Reply = Partial<{ text: string; json: unknown; isError: boolean; errorCode: string; image: string }>;
type Handler = (args: Record<string, any>) => Reply | Promise<Reply>;

const calls: { tool: string; args: Record<string, any> }[] = [];
let handlers: Record<string, Handler> = {};
let driverAvailable = true;
let driverVersion = "0.64.2";
let driverPid = 100;
let connectCount = 0;

const listedTools = [
  { name: "page", input_schema: { required: ["action", "pid", "window_id"], properties: { action: {}, pid: {}, window_id: {}, session: {} } } },
  { name: "list_windows", input_schema: { properties: { app: {}, pid: {}, session: {} } } },
  { name: "list_sessions", input_schema: { properties: { cursor: {}, limit: {} } } },
  { name: "browser_cdp", input_schema: { properties: { target_id: {}, tab_id: {}, method: {}, params: {}, session: {} } } },
];

mock.module("@trycua/cua-driver", () => ({
  CuaDriver: { connect: () => {
    connectCount++;
    const versionAtConnect = driverVersion;
    const pidAtConnect = driverPid;
    return {
      isAvailable: () => driverAvailable,
      metadata: async () => ({ driverVersion: versionAtConnect, contractVersion: "0.12.0", pid: pidAtConnect }),
      listToolsJson: async () => JSON.stringify({ tools: listedTools }),
      callTool: async (tool: string, json: string) => {
        const args = JSON.parse(json);
        calls.push({ tool, args });
        const reply = (await handlers[tool]?.(args)) ?? {};
        return {
          text: reply.text ?? "", isError: reply.isError ?? false, errorCode: reply.errorCode, degraded: false, rawJson: "{}",
          structuredJson: reply.json === undefined ? undefined : JSON.stringify(reply.json),
          images: reply.image ? [{ mimeType: "image/png", dataBase64: reply.image }] : [],
        };
      },
    };
  } },
}));

const { createDesktopCore, formatSessionLabel } = await import("../src/index.ts");

const onMacOS = process.platform === "darwin";
Object.defineProperty(process, "platform", { value: "darwin" });

const adapter: DesktopHostAdapter = {
  packageName: "test-cua",
  sessionPrefix: "test",
  profileEnvVar: "TEST_CUA_PROFILE",
  defaultAgentDirHost: "omp",
  connectionSymbol: "test-cua.cua-driver",
  desktopPrompt: "Use desktop_observe and desktop_act.",
  normalizeToolArguments: input => {
    if (input === null || typeof input !== "object" || Array.isArray(input)) return input;
    const { i: _intent, ...args } = input as Record<string, unknown>;
    return args;
  },
  appendSystemPrompt: (event: { systemPrompt: string[] }, lines: string[]) => ({ systemPrompt: [...event.systemPrompt, ...lines] }),
  hasSessionSwitch: true,
};

let snapshotCounter = 0;
function stateReply(elements: { role: string; label?: string; actions?: string[]; is_password?: boolean; value?: unknown }[], tree = '- [0] AXWindow "Notes"') {
  const snapshot_id = `s${String(++snapshotCounter).padStart(8, "0")}`;
  return {
    json: {
      app_name: "Notes", window_title: "Notes", pid: 10, window_id: 100, snapshot_id, ui_tree_revision: snapshotCounter,
      returned_element_count: elements.length, total_element_count: elements.length, tree_markdown: tree,
      elements: elements.map((element, element_index) => ({ element_index, element_token: `${snapshot_id}:${element_index}`, ...element })),
    },
  };
}

const loaded: { emit: (event: string) => Promise<unknown> }[] = [];
function load(options?: DesktopOptions) {
  const tools = new Map<string, any>();
  const commands = new Map<string, any>();
  const events = new Map<string, Function[]>();
  const pi = {
    registerTool: (tool: any) => tools.set(tool.name, tool),
    registerCommand: (name: string, command: any) => commands.set(name, command),
    on: (event: string, handler: Function) => events.set(event, [...(events.get(event) ?? []), handler]),
  };
  createDesktopCore(adapter, options)(pi);
  const notices: string[] = [];
  const ctx = { sessionManager: { getSessionId: () => "sess-1" }, hasUI: true, ui: { notify: (m: string) => notices.push(m), setStatus: () => {} } };
  const run = async (name: string, input: unknown, signal?: AbortSignal) => {
    const result = await tools.get(name).execute("call", input, signal, undefined, ctx);
    return { ...result, text: result.content.filter((p: any) => p.type === "text").map((p: any) => p.text).join("\n") };
  };
  const emit = async (event: string, payload: unknown = {}) => {
    let last: unknown;
    for (const handler of events.get(event) ?? []) last = await handler(payload, ctx);
    return last;
  };
  const command = (args: string) => commands.get("desktop").handler(args, ctx);
  const binding = { run, emit, command, notices };
  loaded.push(binding);
  return binding;
}

afterEach(async () => {
  for (const binding of loaded.splice(0)) await binding.emit("session_shutdown");
});

beforeEach(() => {
  snapshotCounter = 0;
  calls.length = 0;
  driverAvailable = true;
  driverVersion = "0.64.2";
  driverPid = 100;
  handlers = {
    list_windows: () => ({ json: { windows: [{ app_name: "Notes", pid: 10, window_id: 100, title: "Notes", is_on_screen: true, on_current_space: true, bounds: { x: 0, y: 0, width: 800, height: 600 } }] } }),
  };
});

test("core routes sessions from live schemas, attaches snake_case input_schema on error, and blocks install_extension", async () => {
  handlers.browser_cdp = () => ({ json: { ok: true } });
  handlers.list_sessions = () => ({ json: { sessions: [] } });
  handlers.page = () => ({ isError: true, text: "Missing required parameter: action" });
  const { run } = load();

  expect(formatSessionLabel("test", "abc-123", "Work")).toBe("test-work-abc-123");
  await run("desktop_driver", { tool: "browser_cdp", args: { target_id: "t", tab_id: "tab", method: "Page.reload" } });
  await run("desktop_driver", { tool: "list_sessions", args: {} });
  expect(calls.find(c => c.tool === "browser_cdp")!.args.session).toBe("test-default-sess-1");
  expect(calls.find(c => c.tool === "list_sessions")!.args.session).toBeUndefined();

  const err = await run("desktop_driver", { tool: "page", args: {} });
  expect(err.isError).toBe(true);
  expect(err.text).toContain('input schema for page: {"required":["action","pid","window_id"]');

  const blocked = await run("desktop_driver", { tool: "install_extension", args: { name: "perception", confirm: true } });
  expect(blocked.isError).toBe(true);
  expect(blocked.text).toContain("blocked_tool");
});

test("first state of a newly opened window includes late-loading accessibility controls", async () => {
  let ready = false;
  handlers.get_window_state = () => {
    if (ready) return stateReply([{ role: "AXWindow" }, { role: "AXButton", label: "Continue" }], '- [0] AXWindow\n  - [1] AXButton "Continue"');
    ready = true;
    return { json: { ...stateReply([{ role: "AXWindow" }]).json, truncated: false } };
  };
  const { run } = load();
  const state = await run("desktop_observe", { action: "state", pid: 10, window_id: 100 });
  expect(state.text).toContain('[1] AXButton "Continue"');
});

test("core supports auto-diff reads, preserves tokens across diffs, and skips auto-diff on drag", async () => {
  handlers.get_window_state = args => {
    if (args.since === "latest") {
      const snapshot_id = `s${String(++snapshotCounter).padStart(8, "0")}`;
      return { json: { app_name: "Notes", window_title: "Notes", pid: 10, window_id: 100, snapshot_id, ui_tree_revision: 50, since: "s00000001", since_status: "diff", tree_diff: 'since s00000001: 0 added, 1 changed, 1 removed.\n~ [2] AXStaticText = "Count 1"\n- [3] AXButton "Gone"', elements: [{ element_index: 2, role: "AXStaticText", element_token: `${snapshot_id}:2` }] } };
    }
    return stateReply([{ role: "AXWindow" }, { role: "AXButton", label: "Inc" }, { role: "AXStaticText" }, { role: "AXButton", label: "Gone" }], '- [0] AXWindow "Notes"\n  - [1] AXButton "Inc"\n  - [2] AXStaticText = "Count 0"\n  - [3] AXButton "Gone"');
  };
  handlers.click = () => ({ json: { effect: "confirmed" } });
  handlers.drag = () => ({ json: { effect: "unverifiable" } });
  const { run } = load();

  await run("desktop_observe", { action: "state", pid: 10, window_id: 100 });
  const first = await run("desktop_act", { pid: 10, window_id: 100, steps: [{ op: "click", index: 1 }] });
  expect(first.text).toContain("diff=diff");
  const removed = await run("desktop_act", { pid: 10, window_id: 100, steps: [{ op: "click", index: 3 }], observe: false });
  expect(removed.text).toContain("invalid_element");
  const unchanged = await run("desktop_act", { pid: 10, window_id: 100, check_unchanged: true, steps: [{ op: "click", index: 1 }], observe: false });
  expect(unchanged.isError).toBeUndefined();
  expect(calls.filter(c => c.tool === "click").at(-1)!.args).toMatchObject({ element_token: "s00000002:1", ui_tree_revision: 50 });

  await run("desktop_act", { pid: 10, window_id: 100, steps: [{ op: "drag", from: [1, 2], to: [3, 4] }] });
  expect(calls.filter(c => c.tool === "get_window_state").at(-1)!.args.since).toBeUndefined();
});

test("a stale retry cannot redirect a later step to a different control", async () => {
  handlers.get_window_state = () => stateReply([
    { role: "AXWindow" }, { role: "AXButton", label: "Next" }, { role: "AXButton", label: snapshotCounter ? "Delete" : "Preview" },
  ]);
  handlers.click = args => args.element_token === "s00000001:1" ? { isError: true, errorCode: "stale_element_token" } : {};
  const { run } = load();
  await run("desktop_observe", { action: "state", pid: 10, window_id: 100 });
  const result = await run("desktop_act", { steps: [{ op: "click", index: 1 }, { op: "click", index: 2 }], observe: false });
  expect(result.details.code).toBe("ui_changed");
  expect(calls.filter(c => c.tool === "click").map(c => c.args.element_token)).toEqual(["s00000001:1", "s00000002:1"]);
});

test("double_click, right_click and hotkey steps use the click and press_key tools that driver 0.87 kept", async () => {
  handlers.get_window_state = () => stateReply([{ role: "AXWindow" }, { role: "AXButton", label: "Save" }]);
  handlers.click = () => ({ json: {} });
  handlers.press_key = () => ({ json: {} });
  const { run } = load();
  await run("desktop_observe", { action: "state", app: "Notes" });
  calls.length = 0;
  const result = await run("desktop_act", { steps: [
    { op: "double_click", index: 1 },
    { op: "right_click", x: 5, y: 6, modifiers: ["shift"] },
    { op: "hotkey", keys: ["cmd", "shift", "s"], index: 1, delivery: "foreground" },
  ], observe: false });
  expect(result.isError).toBeUndefined();
  expect(calls.map(call => call.tool)).toEqual(["click", "click", "press_key"]);
  expect(calls[0]!.args).toMatchObject({ count: 2, element_token: "s00000001:1" });
  expect(calls[1]!.args).toMatchObject({ button: "right", x: 5, y: 6, modifier: ["shift"] });
  expect(calls[2]!.args).toMatchObject({ key: "s", modifiers: ["cmd", "shift"], element_token: "s00000001:1", delivery_mode: "foreground" });
});

test("verify polls window reads, fails only on disproof, and leaves element indices usable", async () => {
  const verifyRead = (args: Record<string, any>) => String(args.session).endsWith("-verify");
  let reads = 0;
  let checked: Record<string, unknown> = {};
  handlers.get_window_state = args => {
    if (!verifyRead(args)) return stateReply([{ role: "AXWindow" }, { role: "AXButton", label: "Save" }]);
    const reply = stateReply([]);
    Object.assign(reply.json, { elements_complete: true, observations: [{ role: "AXStaticText", value: ++reads < 2 ? "Count 0" : "Count 1" }] }, checked);
    return reply;
  };
  handlers.press_key = () => ({ json: {} });
  handlers.click = () => ({ json: {} });
  handlers.end_session = () => ({ json: {} });
  const { run, emit } = load();
  await run("desktop_observe", { action: "state", app: "Notes" });
  const act = (verify: unknown[]) => run("desktop_act", { steps: [{ op: "key", key: "tab" }], verify, verify_timeout_ms: reads ? 0 : 2000, observe: false });

  const passed = await act([{ role: "AXStaticText", value: "Count 1" }, { window_exists: true }]);
  expect(passed.isError).toBeUndefined();
  expect(passed.text).toContain("verify: satisfied");
  expect(reads).toBe(2);

  const disproved = await act([{ role: "AXStaticText", value: "private" }]);
  expect(disproved.isError).toBe(true);
  expect(disproved.text).toContain("verify: unsatisfied");
  expect(disproved.text).not.toContain("private");

  // A partial read cannot prove that a control is missing, and a secure field never confirms or denies its value.
  checked = { elements_complete: false };
  expect((await act([{ role: "AXButton", label: "Gone" }])).isError).toBeUndefined();
  checked = { elements: [{ role: "AXSecureTextField", label: "Password", value: "x" }] };
  expect((await act([{ label: "password", value: "y" }])).text).toContain("verify: unknown");

  await run("desktop_act", { steps: [{ op: "click", index: 1 }], observe: false });
  expect(calls.filter(call => call.tool === "click").at(-1)!.args.element_token).toBe("s00000001:1");
  await emit("session_shutdown");
  expect(calls.filter(call => call.tool === "end_session").map(call => call.args.session)).toContain("test-default-sess-1-verify");
});

test("a resumed host session gets a new label when another connection ended the old one", async () => {
  const ended = "test-default-sess-1";
  const listed = handlers.list_windows!;
  handlers.list_windows = args => args.session === ended ? { isError: true, errorCode: "session_ended", text: "session has ended" } : listed(args);
  handlers.start_session = () => ({ isError: true, errorCode: "session_unavailable", text: "session is not available to this transport" });
  const { run } = load();
  const first = await run("desktop_observe", { action: "windows" });
  expect(first.isError).toBeUndefined();
  expect(first.text).toContain("Notes");
  await run("desktop_observe", { action: "windows" });
  const labels = calls.filter(call => call.tool === "list_windows").map(call => call.args.session);
  expect(labels).toHaveLength(3);
  expect(labels[1]).toStartWith(`${ended}-`);
  expect(labels[2]).toBe(labels[1]);
});

test("typed text and secure diff values stay out of action logs and driver details", async () => {
  const { run } = load();
  const target = { pid: 10, window_id: 100 };
  const tree_diff = [
    '+ [1] AXSecureTextField = "added text"',
    '~ [2] AXSecureTextField = "changed text" [actions=[press]]',
    `~ [3] AXSecureTextField (${"x".repeat(360)}) = "${"long text".repeat(40)}"`,
  ].join("\n");
  handlers.get_window_state = args => args.since
    ? { json: { ...target, tree_diff } }
    : stateReply([{ role: "AXWindow" }, { role: "AXSecureTextField" }]);
  await run("desktop_observe", { action: "state", ...target });
  const result = await run("desktop_act", { steps: [{ op: "type", index: 1, text: "typed text" }] });
  expect(calls.find(c => c.tool === "type_text")?.args.text).toBe("typed text");
  expect(result.text).toContain("type [1] AXSecureTextField");
  expect(result.text).not.toContain("typed text");
  expect(result.text).toContain('+ [1] AXSecureTextField = "••••"\n~ [2] AXSecureTextField = "••••" [actions=[press]]');
  const diff = await run("desktop_driver", { tool: "get_window_state", args: { ...target, since: "latest" } });
  expect(JSON.stringify(diff)).not.toMatch(/added text|changed text|long text/);
});

test("core redacts password fields, preserves JEV indices on refusal, supports cua.json, and reconnects after daemon restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cua-core-test-"));
  const savedKey = process.env.AI_GATEWAY_API_KEY;
  delete process.env.AI_GATEWAY_API_KEY;
  const realFetch = globalThis.fetch;
  const payloads: string[] = [];
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    payloads.push(String(init.body));
    return new Response(JSON.stringify({ answers: { target: { type: "choice", choice: "2", confidence: 0.9, probabilities: { "2": 0.9 } } } }));
  }) as typeof fetch;
  try {
    await writeFile(join(dir, "cua.json"), JSON.stringify({ jevApiKey: "!printf core-test-key" }));
    handlers.get_window_state = () => stateReply(
      [
        { role: "AXWindow" },
        { role: "AXTextArea", label: "Notes", actions: ["AXConfirm"] },
        { role: "AXButton", label: "Delete", actions: ["AXPress"] },
        { role: "AXTextField", label: "Pass", is_password: true, actions: ["AXConfirm"] },
        { role: "AXProgressIndicator", label: "Spinner", value: null },
      ],
      '- [0] AXWindow "Mail"\n  - [1] AXTextArea (Notes) = "secret line 1\nsecret line 2"\n  - [2] AXButton (Delete) [actions=[press]]\n  - [3] AXTextField (Pass) = "topsecret"\n  - [4] AXProgressIndicator (Spinner)',
    );
    handlers.health_report = () => ({ json: { schema_version: "1", overall: "ok", checks: [{ name: "tcc_accessibility", status: "pass", message: "Accessibility is granted." }] } });
    const { run, command, notices } = load({ agentDir: dir });

    const observed = await run("desktop_observe", { action: "state", pid: 10, window_id: 100, i: "check mail" });
    expect(observed.text).not.toContain("topsecret");
    expect(observed.text).not.toContain('AXProgressIndicator (Spinner) = "0"');

    await command("jev on");
    const refused = await run("desktop_act", { pid: 10, window_id: 100, steps: [{ op: "click", target: "delete button" }] });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("jev_needs_index");
    expect(payloads.join("\n")).not.toContain("secret line 1");
    expect(payloads.join("\n")).not.toContain("topsecret");

    // JEV picks the new [2], but the caller's explicit [1] still refers to Notes.
    handlers.get_window_state = () => stateReply(
      [{ role: "AXWindow" }, { role: "AXButton", label: "Delete" }, { role: "AXButton", label: "Next", actions: ["AXPress"] }],
      '- [0] AXWindow\n  - [1] AXButton (Delete)\n  - [2] AXButton (Next)',
    );
    const mixed = await run("desktop_act", { steps: [{ op: "click", target: "next" }, { op: "click", index: 1 }], observe: false });
    expect(mixed.details.code).toBe("ui_changed");
    expect(calls.filter(c => c.tool === "click").map(c => c.args.element_token)).toEqual(["s00000003:2"]);

    await command("status");
    expect(notices.at(-1)).toContain("health ok");

    const connectsBefore = connectCount;
    driverAvailable = false;
    await command("reset");
    driverVersion = "0.65.0";
    driverPid = 200;
    driverAvailable = true;
    await command("status");
    expect(connectCount).toBeGreaterThan(connectsBefore);
    expect(notices.at(-1)).toContain("cua-driver 0.65.0");
  } finally {
    globalThis.fetch = realFetch;
    if (savedKey !== undefined) process.env.AI_GATEWAY_API_KEY = savedKey;
    await rm(dir, { recursive: true, force: true });
  }
});

test.skipIf(!onMacOS)("sips compresses oversized screenshots to JPEG without resizing", async () => {
  const { default: sharp } = await import("sharp");
  const input = await sharp({ create: { width: 1000, height: 600, channels: 3, background: "#406080" } }).png({ compressionLevel: 0 }).toBuffer();
  handlers.get_window_state = () => ({ ...stateReply([]), image: input.toString("base64") });
  const { run } = load();
  const result = await run("desktop_observe", { action: "screenshot", pid: 10, window_id: 100 });
  expect(result.isError).toBeUndefined();
  const image = result.content.find((p: any) => p.type === "image");
  expect(image.mimeType).toBe("image/jpeg");
  expect(image.data.length).toBeLessThanOrEqual(1_000_000);
});
