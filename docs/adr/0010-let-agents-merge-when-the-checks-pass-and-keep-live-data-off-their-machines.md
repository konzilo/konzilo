# ADR 0010: Let agents merge when the checks pass, and keep live data off their machines

**Date:** 2026-10-28, amended 2026-12-19 and 2026-12-20 · **Status:** Accepted, settled by Thomas: agents merge to `main` when CI is green, and until the first usable version, when CI goes on, when the local gate passes (2026-11-03); agents never pull a live site's data down, and only Thomas pulls a live site down; agents run system jobs on a live server after his yes, and data jobs stay the operator's. Amended 2026-12-19, at the triage of package #148, for #144. Settled by Thomas on 2026-12-19, in place of what was settled for him at that triage: CI goes on with the release that ships #345, which Thomas placed in Package 04A (#148) the same day, and takes the gate's Linux part over. From then on GitHub's free runners run the unit suite and the Linux checks on the pinned Node at every push, with the checks that are the same on every system, the audit and the one Markdown reader, and with no secret and no paid runner; the Mac's gate no longer runs them. A merge to `main` rests on both: `npm run gate` on the Mac, with the unit suite on macOS and the acceptance suite, and the workflow green on the same commit, so that nothing is tested twice. "When CI is green" is read so. Left to the agent, a choice he may veto: the unit suite on macOS stays in the gate, since a site's developer runs the core's code on their own machine, often a Mac, and no GNU tools are asked of them. Settled by Thomas on 2026-12-19, and amended so on 2026-12-20 for #332: a gate that keeps the passes of acceptance files nothing has changed for passes on its commit as a whole gate does, where `waves.md`'s rule for kept passes allows it, and a red gate is settled in part only by his rule there (ADR 0102). Settled by Thomas on 2026-12-20, and amended so for #346: a merge rests on a gate that runs what the change can reach and keeps the other passes, and a red gate needs no second whole gate (ADR 0103).

## Decision

- **Agents do most of the work, each in its own worktree, and merge to `main` when CI is green,** or, while CI is off, when `npm run gate` passes on that commit, keeping the passes `waves.md` allows it to keep, which are those of the files the change does not reach (ADR 0102, ADR 0103). Once CI is on, a merge still rests on `npm run gate` on that commit, since CI runs no acceptance suite; a red check in CI is a fault to find, and neither replaces nor relaxes the gate (2026-12-19). The gate is to be as strict as CI would be: a fresh clone, on the pinned Node, in Linux as well as on the machine at hand. Everything that costs money, reaches outside this repository or makes it public waits for Thomas (`docs/agents/autonomy.md`).
- **CI must check what matters:** a piece of work is done only when an automatic test proves it.
- **Agents develop with fictional demo content.** They never copy a live site's data to a machine of their own. No agent key reaches a customer's Forgejo, and a clone of content is a data job.
- **An agent runs a system job on a live server only after Thomas has said yes in the conversation,** to that job on that site.

## Why

- Moving a site between live and local stays easy for Thomas, and customer data never lands on an agent's machine.
- Agents doing the routine work saves Thomas the most time, and a yes in the conversation keeps him in charge of each change to a live site.

## Consequences

The hosting layer's server command enforces it per SSH key, and an agent's key is refused data jobs.
