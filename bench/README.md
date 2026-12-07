# Benchmarking the macOS adapters with cua-bench

Run from `cua-core` with sibling `pi-cua` and `omp-cua` checkouts. Requires Apple Silicon macOS, the Swift compiler, Node 22.19+, Bun, npm, uv, Git, and CuaDriver.app with Accessibility and Screen Recording granted. The first run fetches the dataset and Python dependencies.

```sh
bash bench/compare.sh
# Quick check: one variant, both hosts, both core builds
bash bench/compare.sh --tasks fill-form --variants 0
```

The script installs each host's locked dependencies in scratch directories. It runs the installed core first, replaces that package with an npm tarball built from this checkout, and repeats. It prints the directory containing `before.jsonl` and `after.jsonl`. It doesn't link or install anything into the user's agent profiles or sibling checkouts.

## What the score measures

`widgets.py` uses the `cua-bench==0.4.34` SDK to load five task families from [`cua-bench-basic@1.0`](https://github.com/trycua/cua/tree/6762bcf63b616c6de86ab7b2309686150913105b/libs/cua-bench/datasets/cua-bench-basic). It calls the upstream setup and evaluator unchanged. These tasks normally launch Linux webview windows; here each trial launches its own disposable macOS WKWebView with the task's inline HTML. Button distractors are seeded by variant. The evaluator reads the widget state over a private pipe. Only the fixture PID, window ID, task name and public instruction reach the action policy.

Both arms use the same scripted policy through the tools registered by the real extensions: Pi on Node, OMP on Bun, both talking to CuaDriver.app. No LLM, JEV service, evaluator feedback, DOM selectors or foreground input drives the actions. The slider policy locates the thumb in the window screenshot and uses its returned AX value for at most one correction. For forms, it types into empty fields by index, checks their values, then selects and submits. A tool error stops the policy; setup or evaluator errors abort the run rather than becoming task failures.

Each row records the upstream reward before and after input, tool calls, text characters returned (not tokens), whether the first read exposed the web area, and milliseconds from the first observe to the end of the policy. Timing excludes compiling/loading the fixture, importing the host, and scoring. The slider variant starting at its requested value of 50 is logged but excluded from the success denominator. This is a paired adapter benchmark, not a Linux leaderboard score or an estimate of autonomous agent success.

## Recorded comparison

macOS 27.2.1 (arm64), CuaDriver.app and SDK 0.64.2, Node 24.22.1, Bun 1.4.5. Both hosts locked `@edlsh/cua-core@0.2.1`; host source revisions were `pi-cua@4cfd5f1` and `omp-cua@adcd011`. One run per variant per host per build, 100 trials total. Raw rows: [locked core](results/before.jsonl) and [candidate](results/after.jsonl).

| Per host | Pi before | Pi after | OMP before | OMP after |
| --- | ---: | ---: | ---: | ---: |
| Eligible tasks passed | 21/24 | 24/24 | 21/24 | 24/24 |
| Form submissions passed | 0/3 | 3/3 | 0/3 | 3/3 |
| Web area present on first observe | 0/25 | 25/25 | 0/25 | 25/25 |
| Tool calls across eligible tasks, including failures | 81 | 61 | 81 | 61 |
| Median calls, click / text / dropdown | 3 | 2 | 3 | 2 |

On the locked core, all six form trials lost the country popup's index after text entry. The driver returned only changed rows; the adapter discarded the rest of the snapshot. Merging deltas from the matching baseline fixed the forms. A separate, bounded second walk when a new window initially exposes only its root saved a model-facing observe call. It does not retry input or override an explicit walk budget.

In a diagnostic run, direct AX slider writes left all four non-default slider targets unchanged on both hosts. AX writes across WebKit text fields could also change the *previous* field. The recorded comparison uses the same screenshot-drag and indexed typing policies on both builds. Those policy choices are documented in the desktop skills; the success gain in the table is from the core changes, not from giving the candidate a different solver.
