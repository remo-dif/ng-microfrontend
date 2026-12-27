# B2B Performance Check

**One critical web flow. Five days. A measured baseline and a clear decision on what to fix first.**

Choose a flow your team cares about, such as opening a product catalogue or loading an orders screen. I’ll measure it on a production build, trace where users wait, and test one targeted improvement where the evidence supports it.

## What you get

- A reproducible baseline with the test setup, commands, and measurements your team can rerun.
- A request waterfall and a prioritized list of bottlenecks.
- A before-and-after comparison for the tested change, including any inconclusive results.
- A CI guardrail for a key behavior, such as verifying that the production build boots and renders API-backed content.

## What this looks like in practice

I chose **Native Federation** for the Angular demo so the main application could load a separately built and deployable catalogue at runtime while sharing the Angular runtime. That gives the catalogue an independent release path. It also adds startup requests and makes the main application and catalogue depend on compatible Angular versions.

Preloading the federation manifest brought the **API-backed product card on screen 183 ms earlier at the median** across nine cold production-build runs per variant, with identical JavaScript transfer. [Read the case study and reproduction steps](./case-study-01.md)

The result comes from a personal repository using synthetic catalogue data, throttled desktop Chromium, and uncompressed localhost HTTP. Real-user performance, production CDN behavior, and client outcomes were outside the measurement.

## Engagement terms

| Option   | Fixed fee | Scope                                                       |
| -------- | --------: | ----------------------------------------------------------- |
| Standard |    €2,400 | One flow over five days                                     |
| Pilot    |    €1,500 | Same scope, with a written reference agreed in the contract |

To get started, share the flow you want measured and how your team runs its production build against representative test data.
