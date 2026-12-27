# Case Study #1 — Cold load of a federated product catalogue

The test flow is a cold visit to the shell's public `/products` URL through the first render of API-backed product cards. It exercises the shell, federation, and catalogue together. This is a demonstration on a personal repository, with synthetic data and no client engagement or field measurements.

## Architecture and three risks

Angular 20.3 and Nx 21.6.11 build a Native Federation shell and five remotes. The [local manifest](../apps/shell/public/federation.manifest.json) maps auth, products, orders, profile, and admin to ports 4201–4205. The [manifest generator](../tools/generate-federation-manifest.mjs) can map those names to deployment paths under one origin. The [shell router](../apps/shell/src/app/app.routes.ts) loads each remote's `./Routes` exposure and reads its `remoteRoutes` export. Login and products are public, orders and profile require authentication, and admin also has a role guard.

Shared libraries provide models, platform configuration, an API client, auth state/guards/interceptor, and header UI. The shell configures HTTP and the platform token. Products consumes those through the shared API client.

| Risk                          | Evidence and consequence                                                                                                                                                                                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Singleton version coupling    | All six federation configs use `shareAll` with `singleton: true`, `strictVersion: true`, and `requiredVersion: 'auto'`. Independently deployed artifacts can disagree on versions. The configuration alone does not establish how many shared chunks this flow downloads.                        |
| Boot waterfall                | Shell [main.ts](../apps/shell/src/main.ts) initializes federation from the manifest before bootstrapping Angular. Route exposure loading and then the catalogue request follow. Inspect the trace for unrelated remote entries on the critical path and for the actual overlap between requests. |
| Host–remote provider coupling | [Products](../products/src/app/remote.routes.ts) injects the shared API client, which depends on shell HTTP and `PLATFORM_CONFIG` when federated. The demo fallback can mask an API regression if a check only asserts that the heading appears.                                                 |

## Reproduce the benchmark

From the root of a clean checkout, select Node 22 with Corepack available on the same PATH. Make sure localhost ports 4200–4205 are free, then run:

```sh
node --version
corepack pnpm --version
corepack pnpm install --frozen-lockfile
corepack pnpm exec playwright install chromium
corepack pnpm build:mfes
node tools/benchmark-products.cjs
```

Check that `node --version` reports 22.x and `corepack pnpm --version` reports the repository's pinned pnpm 11.25.0. Explicitly invoking `corepack pnpm` uses Corepack from the selected Node installation and bypasses a global pnpm shim that may launch a different Node version. On Linux, use `corepack pnpm exec playwright install --with-deps chromium` if system browser dependencies are missing. Run the harness after the production build exits successfully. Native Federation can regenerate tracked `tsconfig.federation.json` files during the build.

Production federation targets are serialized within each Nx runner. A parallel clean build could complete successfully but emit a shell Angular core module missing the `LOCALE_ID` export, which prevented the catalogue from booting. If checking a previously affected checkout, use fresh build artifacts from a clean worktree.

The [benchmark harness](../tools/benchmark-products.cjs) starts and stops its own loopback servers, serves the catalogue fixture over HTTP, and prints JSON lines for the revision and runtime versions, all nine samples, and the median. It exits with an error on an invalid sample rather than publishing a partial median. Redirect standard output to a file outside the checkout if you want to retain the samples. Run with minimal background load and use the same OS, browser and power settings for both revisions.

To repeat the historical baseline at `5c752bf80e8d591948bf835ad67ddce4f7be3e71` or the preload variant at `b2c03ce`, use a separate checkout with the same install and browser setup. These revisions predate the Nx serialization setting. Replace their `build:mfes` invocation with the explicit serial build below:

```sh
corepack pnpm exec nx run-many -t federation-build --projects=shell,auth,products,orders,profile,admin --parallel=1
```

From the checkout containing the current harness, run `node tools/benchmark-products.cjs ../path-to-historical-checkout`. That path supplies the production artifacts and the lockfile-installed Playwright dependency. New runs produce new measurements. The tables below preserve the original results.

### Measurement protocol

1. Use Node 22, pnpm 11.25.0, and the same locked Chromium version for both revisions. Run the frozen install and use the build command above for the revision under test. Serve `dist/apps/shell/browser` on localhost:4200 with an HTML fallback for `/products`. Serve `dist/<remote>/browser` on the five manifest ports with CORS enabled for the shell. Verify the manifest and remote entries return JSON.
2. Serve `GET /api/products` from the shell origin with a fixed JSON payload and latency policy. The [CI fixture](../apps/shell-e2e/src/products-federation.spec.ts) supplies a reproducible one-product payload. Use an HTTP endpoint for timing runs so the request goes through the network profile. Record the server command, headers, compression, fixture bytes, OS, CPU, and browser version. Keep them fixed.
3. Use desktop Chromium at 1365 × 768 with device scale factor 1, 4× CPU slowdown, 150 ms latency, 1.6 Mbps download, and 750 Kbps upload. Open a fresh browser context with a cold cache for each direct navigation. Collect nine valid runs per revision, alternating revisions where practical. Use a fixed 10-second capture window and report timeouts and failed fixture renders separately.
4. Record the final LCP candidate and its element in each trace, plus when the fixture card first becomes visible. LCP can reflect shell or demo content, so report the card timing alongside it. Sum JS transferred bytes and decoded JS response body bytes across shell and remote origins in the same window. Use network logs that capture cross-origin responses. Report JS parse/compile time separately from decoded size, using the same trace tooling for both revisions.

| Metric                                   | Before                                | After                  | Change         |
| ---------------------------------------- | ------------------------------------- | ---------------------- | -------------- |
| Median LCP (ms), with candidate element  | 7,120 — `h2` “Signal-powered monitor” | 6,940 — same candidate | −180 (−2.5%)   |
| Median time to fixture card (ms)         | 7,284.3                               | 7,101.5                | −182.8 (−2.5%) |
| Median JS transfer (KiB)                 | 819.9                                 | 819.9                  | 0.0            |
| Median decoded JS (KiB)                  | 813.0                                 | 813.0                  | 0.0            |
| Median JS parse/compile trace spans (ms) | 597.3                                 | 581.7                  | −15.6 (−2.6%)  |

Baseline captured 2026-12-26 on application revision `5c752bf80e8d591948bf835ad67ddce4f7be3e71`, using the production federation outputs from the six-project Nx build. Environment: Windows 11 Pro 10.0.26300, Intel Core i7-13650HX, Node 22.22.1, and headless Chromium 153.0.8010.12 (Playwright 1.63.0). A temporary Node HTTP server served the build outputs on localhost:4200–4205 with `Cache-Control: no-store`, no compression, and no added API delay beyond the configured browser network profile. Each navigation used a fresh context, disabled HTTP cache and service workers, and used the documented viewport and throttling.

| Cold run | LCP (ms) | Fixture card (ms) | Parse/compile spans (ms) |
| -------: | -------: | ----------------: | -----------------------: |
|        1 |    7,112 |           7,283.9 |                    597.3 |
|        2 |    7,232 |           7,385.6 |                    635.0 |
|        3 |    7,200 |           7,354.0 |                    604.2 |
|        4 |    7,036 |           7,202.9 |                    563.6 |
|        5 |    7,120 |           7,284.3 |                    578.8 |
|        6 |    7,176 |           7,333.4 |                    625.7 |
|        7 |    7,072 |           7,239.1 |                    577.3 |
|        8 |    7,084 |           7,251.3 |                    567.4 |
|        9 |    7,144 |           7,298.8 |                    623.6 |

All nine captured runs completed with no timeouts or fixture failures. Each loaded 30 JavaScript responses, totaling 839,556 transferred bytes (including response headers) and 832,560 decoded body bytes, collected using Chromium DevTools Protocol network events across the shell and remote origins. V8 parse/compile durations merge overlapping matching spans on each thread and sum across threads. They include background waiting spans and are a trace proxy for comparison, rather than a CPU-time or blocking-time measure.

The LCP candidate was the same demo product heading in every run. Fixture timing uses a browser frame callback after the API-backed card gains layout, so it approximates visible readiness. The uncompressed loopback transfer and this synthetic throttling profile describe the lab setup. Warm cache, production compression, real backend latency, and field performance remain unmeasured.

## Experiment — preload the federation manifest

### Capture a waterfall

After building the production federation artifacts with the commands above, run:

```sh
node tools/benchmark-products.cjs --waterfall
```

For a historical production build in another checkout, pass its path after the flag: `node tools/benchmark-products.cjs --waterfall ../path-to-checkout`. Redirect stdout to a file to retain the capture. The command prints revision and runtime metadata followed by one diagnostic JSON record with a `requests` array. Use each request's URL, HTTP status, `startMs`, and `endMs` to compare the manifest, remote entry, Angular Core chunk, route exposure, and catalogue API. Timings are relative to the document request start. An unfinished request has a null end time. The diagnostic uses the same fixture, throttling, and capture window as the benchmark and is separate from the nine measured samples. Run without the flag to collect medians.

One diagnostic run per variant captured the waterfall outside the nine-run samples. Times below are request start and finish in milliseconds from navigation.

| Request                   |      Before | With preload |
| ------------------------- | ----------: | -----------: |
| Shell federation manifest | 1,298–1,490 |      184–367 |
| Products remote entry     | 1,709–2,068 |  1,502–1,871 |
| Angular core chunk        | 2,292–5,889 |  2,080–5,681 |
| Products route exposure   | 6,671–6,844 |  6,500–6,676 |
| Catalogue API             | 7,076–7,261 |  6,916–7,096 |

The [shell HTML](../apps/shell/src/index.html) now preloads the existing manifest as an anonymous fetch. The preload starts while the initial scripts download, and the candidate diagnostic recorded one manifest request. The shell still initializes federation in the same order. Angular core remained a large part of the transfer window in both diagnostics.

The candidate was measured on 2026-12-26 using baseline branch commit `7d229a8` plus the HTML preload. The shell production federation build was regenerated and the five remote artifacts were reused. The same browser, harness, fixture, 10-second window and throttling profile were used. All nine runs succeeded with the same LCP element and the same 30 JavaScript responses and byte totals.

| Cold run | LCP (ms) | Fixture card (ms) | Parse/compile spans (ms) |
| -------: | -------: | ----------------: | -----------------------: |
|        1 |    6,924 |           7,085.6 |                    572.4 |
|        2 |    6,968 |           7,153.9 |                    572.2 |
|        3 |    6,964 |           7,137.8 |                    590.0 |
|        4 |    6,940 |           7,101.5 |                    581.7 |
|        5 |    6,892 |           7,049.2 |                    570.6 |
|        6 |    6,968 |           7,131.1 |                    603.4 |
|        7 |    6,932 |           7,084.2 |                    587.6 |
|        8 |    6,956 |           7,120.9 |                    585.5 |
|        9 |    6,892 |           7,066.5 |                    573.2 |

The earlier API request and fixture render are consistent with removing the manifest fetch from the startup chain. The small parse/compile difference falls within the overlap between batches and does not establish a CPU improvement. Baseline and candidate ran in separate batches, so machine drift was uncontrolled. The preload was checked in Chromium, and its competition with other resources under different delivery conditions remains unmeasured.

## Reproducibility check — clean checkout of main

On 2026-12-26, a fresh worktree at main commit `9408c28d83dd084f09221727e4dc2a43698bb1ea` ran the documented commands with Node 22.22.1, Corepack-managed pnpm 11.25.0, and headless Chromium 153.0.8010.12. The frozen install and all six production federation builds completed without the Node 24 engine warning. All nine cold runs completed with no timeouts or fixture failures. Chromium selected the demo product heading “Signal-powered monitor” as LCP in every run.

| Median | Recorded After | Clean-checkout rerun | Drift vs. After |
| --- | ---: | ---: | ---: |
| LCP | 6,940 ms | 6,964 ms | +24 ms (+0.35%) |
| Time to API-backed fixture card | 7,101.5 ms | 7,132.6 ms | +31.1 ms (+0.44%) |
| JS transferred | 819.9 KiB | 819.9 KiB | 0 |
| Decoded JS | 813.0 KiB | 813.0 KiB | 0 |
| V8 parse/compile trace spans | 581.7 ms | 601.0 ms | +19.3 ms (+3.3%) |

JavaScript totals matched exactly at 839,556 transferred bytes and 832,560 decoded bytes per run. Rerun ranges were 6,852–7,028 ms for LCP, 7,027.8–7,179.9 ms for the fixture card, and 564.4–642.7 ms for V8 trace spans. All three ranges overlap the recorded After ranges. The higher medians show run-to-run drift in this lab batch, with no clear evidence of a regression.

### Post-fix clean checkout

On 2026-12-26, a fresh worktree at main commit `07d90ee7802f4788dfd3388e6200a8284c39101b` ran the standard `corepack pnpm build:mfes` command with the production federation targets serialized by Nx. All six builds succeeded and the emitted shell Angular core module exported `LOCALE_ID`. The previous bootstrap error did not recur in the diagnostic capture or any of the nine cold runs. The capture and benchmark used Node 22.22.1 and headless Chromium 153.0.8010.12.

| Request | Recorded After (ms) | Post-fix capture (ms) |
| --- | ---: | ---: |
| Shell federation manifest | 184–367 | 231–408 |
| Products remote entry | 1,502–1,871 | 1,988–2,348 |
| Products route exposure | 6,500–6,676 | 7,413–7,605 |
| Catalogue API | 6,916–7,096 | 8,133–8,355 |

These are request start and finish times from navigation in one diagnostic capture per variant, outside the nine-run samples. All four requests returned HTTP 200 in the post-fix capture. The API request started 1.22 s later in this single capture.

| Median | Recorded After | Post-fix rerun | Drift vs. After |
| --- | ---: | ---: | ---: |
| LCP | 6,940 ms | 6,952 ms | +12 ms (+0.17%) |
| Time to API-backed fixture card | 7,101.5 ms | 7,129.0 ms | +27.5 ms (+0.39%) |
| JS transferred | 819.9 KiB | 819.9 KiB | 0 |
| Decoded JS | 813.0 KiB | 813.0 KiB | 0 |
| V8 parse/compile trace spans | 581.7 ms | 589.3 ms | +7.6 ms (+1.3%) |

The nine-run fixture-card median shifted by 27.5 ms, much less than the API start shift in the single diagnostic. Seven LCP candidates were the demo heading and two were the API-backed fixture heading, making fixture-card timing the more consistent readiness comparison. JavaScript totals stayed at 839,556 transferred bytes and 832,560 decoded bytes per run. These lab measurements do not establish that build serialization changes page performance.

## Further interventions and trade-offs

- If unrelated remote metadata delays shell bootstrap, trial deferring one non-catalogue remote until its first route visit. Rerun its routing smoke coverage and record any first-visit delay for that remote.
- If bundle and trace evidence identify an unnecessary shared dependency on the critical path, narrow one sharing entry at a time while preserving strict sharing for Angular runtime packages. Check for duplicate downloads and version compatibility before adopting the change.

Strict singleton versions reduce runtime duplication but constrain independent releases. More isolation can reduce that coordination cost while increasing bytes or separating runtime state. An Nx monorepo enables atomic source changes, while federation allows distinct deployment units at the cost of runtime contracts and network requests. A single deployable Angular app simplifies those runtime dependencies and gives up independent remote releases.

## CI guardrail and offer

The required GitHub `quality` check on `main` includes Chromium coverage against both development servers and production federation artifacts. The production smoke check requires a successful products remote entry response plus an API-backed fixture card and stock value. Run `node tools/benchmark-products.cjs --smoke` after the production build to repeat it locally. The smoke check verifies boot and rendering without applying the lab throttling profile or a performance budget. Hosted CI timing, real-user p75, production CDN behavior, and client outcomes are outside this demonstration.

**B2B Performance Check.** One flow over five days for €2,400 standard, or €1,500 pilot with a written reference in the contract. Deliverables are a reproducible baseline, prioritized changes, before/after evidence for any tested intervention, and a CI guardrail.
