# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["cua-bench==0.4.34"]
# ///
"""Run pinned cua-bench tasks against sibling pi-cua (Node) and omp-cua (Bun) checkouts."""
import argparse
import asyncio
import json
import os
import plistlib
import subprocess
import tempfile
from pathlib import Path

import cua_bench as cb
from cua_bench.registry import resolve

HERE = Path(__file__).resolve().parent
TASKS = ("click-button", "typing-input", "drag-slider", "select-dropdown", "fill-form")


class Fixture:
    """The two DesktopSession methods these upstream setups and evaluators use."""
    def __init__(self, executable, directory, seed):
        self.executable = executable
        self.seed = seed
        self.html = directory / "task.html"
        self.proc = None

    async def launch_window(self, *, html, title, width, height):
        self.html.write_text(html)
        self.proc = await asyncio.create_subprocess_exec(
            self.executable, self.html, title, str(width), str(height), str(self.seed),
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
        )
        self.window_id = (await self.read())["window_id"]
        return self.proc.pid

    async def read(self):
        line = await asyncio.wait_for(self.proc.stdout.readline(), 15)
        if not line:
            raise RuntimeError("fixture exited without a response")
        return json.loads(line)

    async def execute_javascript(self, pid, javascript):
        assert pid == self.proc.pid
        self.proc.stdin.write((json.dumps(javascript) + "\n").encode())
        await self.proc.stdin.drain()
        response = await self.read()
        if "error" in response:
            raise RuntimeError(response["error"])
        return response["result"]

    async def close(self):
        if self.proc and self.proc.returncode is None:
            self.proc.terminate()
            await self.proc.wait()


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tasks", nargs="+", choices=TASKS, default=TASKS)
    parser.add_argument("--hosts", nargs="+", choices=("pi", "omp"), default=("pi", "omp"))
    parser.add_argument("--variants", type=int, nargs="+", help="default: every variant")
    opts = parser.parse_args()
    dataset = resolve("cua-bench-basic@1.0")
    head = subprocess.check_output(["git", "-C", dataset, "rev-parse", "HEAD"], text=True).strip()
    if head != "6762bcf63b616c6de86ab7b2309686150913105b":
        raise RuntimeError(f"unexpected dataset revision: {head}")
    subprocess.run(["git", "-C", dataset, "diff", "--quiet", "HEAD", "--", "."], check=True)
    apps = Path.home() / "Applications"
    apps.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="cua-widgets-", dir=apps) as temp:
        directory = Path(temp)
        contents = directory / "Widgets.app/Contents"
        executable = contents / "MacOS/Widgets"
        executable.parent.mkdir(parents=True)
        (contents / "Info.plist").write_bytes(plistlib.dumps({
            "CFBundleIdentifier": "dev.edlsh.cua-bench-widgets",
            "CFBundleName": "Widgets", "CFBundleExecutable": "Widgets",
            "CFBundlePackageType": "APPL", "LSUIElement": True,
        }))
        subprocess.run(["swiftc", HERE / "Window.swift", "-o", executable], check=True)
        for name in opts.tasks:
            env = cb.make(str(dataset / name))
            tasks = env.tasks_config_fn()
            for variant in opts.variants if opts.variants is not None else range(len(tasks)):
                for host in opts.hosts:
                    env.current_task = tasks[variant]
                    fixture = env.session = Fixture(executable, directory, variant + 1)
                    try:
                        await env.setup_task_fn(env.current_task, fixture)
                        initial, = await env.evaluate()
                        # No oracle actions or evaluator state reach the adapter.
                        runtime = "node" if host == "pi" else "bun"
                        out = subprocess.check_output([
                            runtime, HERE / "policy.mjs", host, name, env.current_task.description,
                            str(fixture.proc.pid), str(fixture.window_id),
                        ], timeout=45, env={**os.environ, "PI_CODING_AGENT_DIR": temp})
                        metrics = json.loads(out)
                        reward, = await env.evaluate()
                        print(json.dumps({"host": host, "task": name, "variant": variant,
                                          "initial": initial, "reward": reward, **metrics}), flush=True)
                    finally:
                        await env.close()


if __name__ == "__main__":
    asyncio.run(main())
