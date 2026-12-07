// Fixed policy: address visible accessibility rows, never DOM selectors or evaluator state.
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";

const [host, task, prompt, pid, windowId] = process.argv.slice(2);
const hostDir = new URL(`../../${host}-cua/`, import.meta.url);
const { default: register } = await import(new URL("src/index.ts", hostDir));
const tools = new Map(), events = new Map();
register({
  registerTool: tool => tools.set(tool.name, tool),
  registerCommand() {},
  on: (event, cb) => events.set(event, cb),
});
const session = randomUUID();
const ctx = { sessionManager: { getSessionId: () => session }, hasUI: false };
const target = { pid: Number(pid), window_id: Number(windowId) };
const metrics = { calls: 0, chars: 0 };
async function run(name, args) {
  metrics.calls++;
  const result = await tools.get(name).execute("bench", { ...target, ...args }, undefined, undefined, ctx);
  const text = result.content.filter(part => part.type === "text").map(part => part.text).join("\n");
  metrics.chars += text.length;
  if (process.env.CUA_BENCH_DEBUG === "1") console.error(text);
  if (result.isError) throw new Error(text.split("\n")[0]);
  return { text, image: result.content.find(part => part.type === "image") };
}
const act = async steps => (await run("desktop_act", { steps })).text;
function index(tree, role, label = "") {
  const matches = tree.split("\n").filter(row => row.match(/^\s*[-+~] \[\d+\] (\w+)/)?.[1] === role && row.includes(label));
  if (matches.length !== 1) throw new Error(`expected one ${role} "${label}", found ${matches.length}`);
  return Number(matches[0].match(/\[(\d+)\]/)[1]);
}

// Visual policy for the basic task's horizontal grey track. No fixed pixel locations:
// the two flat runs on a scanline end at the thumb. Fail if the track isn't visible.
async function track(image) {
  const sharp = createRequire(new URL("package.json", hostDir))("sharp");
  const { data, info: { width, height, channels } } = await sharp(Buffer.from(image.data, "base64")).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let best;
  for (let y = 0; y < height; y++) {
    let prev;
    for (let x = 0; x < width;) {
      const left = x, i = (y * width + x++) * channels;
      while (x < width) {
        const j = (y * width + x) * channels;
        if (data[j] !== data[i] || data[j+1] !== data[i+1] || data[j+2] !== data[i+2]) break;
        x++;
      }
      if (x-left < width * 0.03 || data[i] < 80 || data[i] === 255 || data[i] !== data[i+1] || data[i] !== data[i+2]) continue;
      if (prev) {
        const gap = left - prev.end, span = x - prev.left;
        if (prev.grey < data[i] && gap > 0 && gap < Math.min(x-left, prev.end-prev.left) && (!best || span > best.span)) {
          best = { y, center: (prev.end + left)/2, min: prev.left + gap/2, max: x - gap/2, span };
        }
      }
      prev = { left, end: x, grey: data[i] };
    }
  }
  if (!best) throw new Error("slider track not visible");
  return best;
}

const start = performance.now();
try {
  let { text: tree } = await run("desktop_observe", { action: "state" });
  metrics.readyOnFirstRead = tree.includes("AXWebArea");
  if (!metrics.readyOnFirstRead) {
    await new Promise(resolve => setTimeout(resolve, 200));
    tree = (await run("desktop_observe", { action: "state" })).text;
  }
  const quoted = prompt.match(/"([^"]+)"/)?.[1];
  let step;
  switch (task) {
    case "click-button": step = { op: "click", index: index(tree, "AXButton", quoted) }; break;
    case "typing-input": step = { op: "set_value", index: index(tree, "AXTextField"), value: quoted }; break;
    case "drag-slider": {
      const value = state => Number(state.match(/AXSlider[^\n]*? = "(\d+)"/)?.[1]);
      const goal = Number(prompt.match(/to (\d+)\./)[1]), initial = value(tree);
      if (goal === initial) break;
      const { y, center, min, max } = await track((await run("desktop_observe", { action: "screenshot" })).image);
      const drag = (from, to) => act([{ op: "drag", from: [from, y], to: [to, y], duration_ms: 250 }]);
      const x = min + (max - min) * goal / 100;
      const landed = value(await drag(center, x));
      // One correction based on the observed movement, never blindly repeat the input.
      if (Number.isFinite(landed) && landed !== initial && Math.abs(landed - goal) > 2) {
        await drag(x, Math.max(min, Math.min(max, x + (x-center)*(goal-landed)/(landed-initial))));
      }
      break;
    }
    case "select-dropdown": step = { op: "key", index: index(tree, "AXPopUpButton"), key: quoted[0].toLowerCase() }; break;
    case "fill-form": {
      const [, name, email, age, country, comments, subscribe, gender] = prompt.match(
        /Name: "([^"]+)", Email: "([^"]+)", Age: (\d+), Country: "([^"]+)", Comments: "([^"]+)", Subscribe to newsletter: (Yes|No), Gender: "(\w+)"/);
      const field = (role, label, text) => ({ op: "type", index: index(tree, role, label), text });
      const fields = [field("AXTextField", "Name *", name), field("AXTextField", "Email *", email),
        field("AXTextField", "Age *", age), field("AXTextArea", "Additional comments", comments)];
      const edited = (await act(fields)).split("\n");
      if (!fields.every(f => edited.some(row => row.includes(`[${f.index}] AXText`) && row.includes(`= ${JSON.stringify(f.text)}`)))) {
        throw new Error("field values not confirmed; not submitting");
      }
      const select = { op: "key", index: index(tree, "AXPopUpButton"), key: country[0].toLowerCase() };
      let selected = await act([select]);
      if (!selected.includes(`= "${country}"`)) selected = await act([select]);
      if (!selected.includes(`= "${country}"`)) throw new Error("country selection not confirmed");
      await act([
        { op: "click", index: index(tree, "AXRadioButton", `"${gender[0].toUpperCase() + gender.slice(1)}"`) },
        ...(subscribe === "Yes" ? [{ op: "click", index: index(tree, "AXCheckBox") }] : []),
        { op: "click", index: index(tree, "AXButton", "Submit form") },
      ]);
      break;
    }
    default: throw new Error(`unsupported task: ${task}`);
  }
  if (step) await act([step]);
} catch (e) {
  metrics.error = e.message;
} finally {
  metrics.ms = Math.round(performance.now() - start);
  await events.get("session_shutdown")({}, ctx);
}
console.log(JSON.stringify(metrics));
