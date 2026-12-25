# Screenshot checklist

Each numbered PNG reserves one screenshot position in the [project README](../../README.md). Replace a file in this directory with a real PNG of the same name. The image, full-size link and caption are already in place. You can replace one file at a time.

File numbers follow the README. The checklist below follows the order of a single lab run.

## First pass

These 14 screenshots appear before readers expand any sections. Capture them in this order.

| Stage | Screenshots | What to keep in frame |
| --- | --- | --- |
| Healthy lab | **01**, **05**, **07** | The service graph, both connections of `api` and the predicted impact of losing `db` |
| Simulated failure | **23**, **24**, **02**, **10** | The terminal result, the same graph after the failure, the active incident and its impact |
| Recovery | **25**, **35** | All three services healthy again and the full alert lifecycle in Grafana |
| Local tools | **29**, **30**, **32**, **33** | Each enable command followed by its browser view |
| CI | **40** | A completed Unified CI run with its quality gate |

For the first pass, you can skip the other screenshots. Still disable each gateway when finished and remove the disposable lab after recording the incident.

## Before you capture

- Use a dedicated demo VM and synthetic accounts. The graph can include unrelated containers on the same host. Check every frame before committing it.
- Use a consistent theme and browser zoom. Aim for 1600 × 900 or larger for full pages. Crop terminal windows to the command and its result. A shorter crop is fine.
- Keep secrets out of the frame. Exclude tokens, passwords, recovery shares, QR codes, cookies, connection strings, browser autofill, real names and private paths. Retake sensitive screenshots before adding files to Git.
- Skip first installation if the VM already exists. Never reinitialize a working deployment for a screenshot.
- Use the [command reference](../../COMMANDS.md) for prerequisites. Run commands from the repository root and use the local URLs printed by the tools.

## Prepare the VM and demo users

Use an initialized VM for daily startup. Create synthetic users with `make demo-seed`, decline credential display during capture, then verify with `make demo-seed-status`.

- [ ] [18-initialize.png](18-initialize.png) — On a genuinely new VM only, capture the final `make initialize` completion summary. Crop out all prompts, private paths and recovery material.
- [ ] [20-startup.png](20-startup.png) — On an initialized VM run `make up`, then `make health`. Capture the startup result and the final healthy status.
- [ ] [21-plan.png](21-plan.png) — Run `make plan`. Show the resource checks and pending steps, cropping local usernames and private filesystem paths.
- [ ] [19-health.png](19-health.png) — Run `make health` and `make check-all`, then print the origin. Frame the final readiness results and local HTTPS URL in a clean terminal.
- [ ] [03-login.png](03-login.png) — Open / in a signed-out browser window. Show the empty login form and GitHub option with password autofill closed.
- [ ] [14-seed.png](14-seed.png) — Capture the two commands and the final dataset counts. Exclude credentials, account identifiers and any earlier terminal history.
- [ ] [04-account.png](04-account.png) — On /profile, frame Sign-in methods and Two-factor authentication for a test user. Leave enrollment closed and hide identifiers.
- [ ] [15-friends.png](15-friends.png) — Open /friends and choose Find people. Apply a filter and show the sort control and synthetic results.
- [ ] [16-profile.png](16-profile.png) — Open a synthetic friend's public profile. Frame the avatar, display name and available friendship or messaging actions.
- [ ] [17-messages.png](17-messages.png) — Open /messages as a demo user. Show the conversation list and a short exchange between two synthetic accounts.

## Start the lab and capture the healthy graph

Run `make demo-up` and `make demo-status`. Wait for healthy services. Keep a second terminal ready for `make demo-watch` and open Grafana before the failure.

- [ ] [22-baseline.png](22-baseline.png) — Show `make demo-up` and `make demo-status` once db, api and web are all healthy. Keep the three service names aligned.
- [ ] [01-topology.png](01-topology.png) — Open /topology with Demo Lab running. Use the zoom controls in Services to keep db, api and web legible. Leave this tab at the same zoom for **24**. Use a second tab for node details and analyses.
- [ ] [05-selected-node.png](05-selected-node.png) — Select the Demo Lab api node in /topology. Show `ft-demo-lab` in Selected node, the outgoing connection to `db` and the incoming connection from `web`.
- [ ] [06-infrastructure.png](06-infrastructure.png) — Switch to Full infrastructure. Zoom in on a service, its network and the Docker host. Keep edge labels readable.
- [ ] [07-blast-radius.png](07-blast-radius.png) — In Infrastructure analyses, choose `svc:ft-demo-lab:db` as the analysis seed and click Run blast radius. Capture the **Current** result with `api` at depth 1 and `web` at depth 2.
- [ ] [08-paths.png](08-paths.png) — Select the lab web node and choose Run attack paths. Capture the returned path labels and score for a current revision.
- [ ] [09-critical.png](09-critical.png) — In Critical nodes choose Refresh. Capture the first ranked nodes with their scores and the analysis revision.

## Reproduce one incident

Use `make demo-fail SERVICE=db` only in the disposable lab. Create the incident before capturing the dashboard. Allow at least a minute plus scrape and evaluation time for the alert to fire.

- [ ] [23-failure-cli.png](23-failure-cli.png) — Capture `make demo-fail SERVICE=db` and a later `make demo-status` after the failure reaches api and web.
- [ ] [24-failure-graph.png](24-failure-graph.png) — Return to /topology without reloading. Match the framing of **01** and show db, api and web as degraded. The containers are still running, so the Down counter can stay at zero.
- [ ] [26-watch.png](26-watch.png) — Start `make demo-watch` before the failure. After login capture a lab state change and analysis summary, excluding the login prompts.
- [ ] [11-create-incident.png](11-create-incident.png) — Before submitting Create incident, show the sample title, severity and the checked db origin from ft-demo-lab.
- [ ] [02-dashboard.png](02-dashboard.png) — Open /dashboard with a demo incident active. Include the incident counters, service health and critical nodes in one frame.
- [ ] [10-impact.png](10-impact.png) — In the room, run blast radius after selecting db at creation. Show recorded origins, potential impact and the highlighted graph.
- [ ] [12-timeline.png](12-timeline.png) — Use two demo accounts. Assign a commander, move to Investigating and add a short note from the second account. Capture the timeline.

## Recover and inspect the same time range

Use `make demo-recover SERVICE=db` and verify health. Keep the Grafana time window wide enough to include the original baseline.

- [ ] [25-recovery.png](25-recovery.png) — Show `make demo-recover SERVICE=db` and a fresh `make demo-status` once all three checks are healthy again.
- [ ] [13-resolution.png](13-resolution.png) — After lab recovery, add a verification note and change the status to Resolved. Capture the final status and timeline entries.
- [ ] [35-grafana-lab.png](35-grafana-lab.png) — After recovery, open Demo Lab - Service Availability. Select a time range spanning healthy, failed and recovered states and show the alert lifecycle.
- [ ] [36-monitoring-cli.png](36-monitoring-cli.png) — Capture the final results of both bootstrap checks in a clean terminal, with no login material or request headers.
- [ ] [37-grafana-pipeline.png](37-grafana-pipeline.png) — Open Monitoring Pipeline - Operational Health for the same time range. Show both scrape indicators and the time-series panels.

## Change the topology

Run `make demo-add-worker`, capture the result and run `make demo-remove-worker`. Record the API node before and after recreation. Finish with `make demo-down` and `make health`.

- [ ] [27-worker.png](27-worker.png) — Place the successful `make demo-add-worker` output beside the graph with the new worker and its dependency on api.
- [ ] [28-recreate.png](28-recreate.png) — Compare the selected API node before and after `make demo-recreate SERVICE=api`. Show the same logical node ID after the graph settles.

## Open and close the optional gateways

Use one gateway at a time on the trusted VM. Check the [operator instructions](../../README.md#operator-tools) and disable each interface when finished.

- [ ] [29-vault-enable.png](29-vault-enable.png) — In a clean terminal run `make vault-ui-enable` and `make vault-ui-status`. Keep the printed URL and ENABLED state in frame.
- [ ] [30-vault-browser.png](30-vault-browser.png) — Open the printed Vault URL. Capture only the empty sign-in screen before entering credentials. Close autofill and hide other tabs.
- [ ] [31-vault-disable.png](31-vault-disable.png) — Capture `make vault-ui-disable`, the DISABLED status and the healthy Vault service in `make health`. Exclude all private data.
- [ ] [32-prisma-enable.png](32-prisma-enable.png) — Show `make prisma-ui-enable` and `make prisma-ui-status` with the local HTTPS address and readiness result. Omit connection strings.
- [ ] [33-prisma-browser.png](33-prisma-browser.png) — Frame the model sidebar and an empty view or synthetic incident titles only. Hide IDs and all user, session and credential fields.
- [ ] [34-prisma-disable.png](34-prisma-disable.png) — Show `make prisma-ui-disable` followed by `make prisma-ui-status` with DISABLED visible.

## Record test evidence

Use actual results from a completed run. The [test runner guide](../development/unified-test-runner.md) lists the required tools.

- [ ] [38-test-plan.png](38-test-plan.png) — Run `make test-plan` and show representative suite names and exclusions. Keep the command visible.
- [ ] [39-test-report.png](39-test-report.png) — Run `make test` with the documented prerequisites. Capture the actual final suite totals and outcome, excluding machine-specific paths.
- [ ] [40-ci.png](40-ci.png) — Open a completed Unified CI run in GitHub Actions. Frame the job matrix and final quality gate with the run identifier.
