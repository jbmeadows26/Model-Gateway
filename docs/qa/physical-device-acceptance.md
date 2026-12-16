# Physical-device cross-device acceptance (P0)

Status: **NOT RUN**. CI browser engines and viewport emulation never certify physical hardware. Use only an isolated preview of the exact reviewed commit, with no provider credentials or paid routes. Do not run these checks against production unless separately approved.

## Evidence matrix

| Physical environment | Browser | Status |
|---|---|---|
| iPhone | Safari | NOT RUN |
| iPad | Safari | NOT RUN |
| Android phone | Chrome | NOT RUN |
| Android tablet | Chrome | NOT RUN |

For each row, record device make/model, OS version, browser version, preview URL and commit SHA, available storage (if exposed), portrait/landscape dimensions, test time, steps and observed output. Use only public fixed test prompts and redact identifiers or credentials. Record screenshots of results and failures where feasible. Do not submit private prompts.

## Repeat on each device

1. Open the isolated workspace in a normal browser profile. Before model installation, enter "Reply with hello." and confirm private execution refuses to run.
2. Open the workspace's inline model installer. Record the URL and original prompt; verify both remain unchanged throughout installation. Verify no model download before explicit consent. Select the compatible model, grant consent, install and wait for verified status. Record installed, available, downloading and incompatible states; do not override a device compatibility hold.
3. Without leaving the workspace, confirm the original prompt is preserved. Run "Name one color." Record the actual visible response. Repeat in landscape and portrait; controls must remain reachable without horizontal clipping.
4. Switch to airplane mode (ensure Wi-Fi is off). In the already-open workspace, run "Name one animal." Record response or exact error. Open a fresh browser tab and navigate to the same workspace URL while offline. Run "Name one fruit." Record response or exact error.
5. Reconnect. Verify cancellation, recovery and model removal. Remain in the workspace and verify the removed model cannot execute without reinstalling.
6. Record whether browser storage estimates and failure messages are available. Do not fill a personal device's disk or induce real OOM by force. Actual resource exhaustion requires a controlled disposable hardware or device-lab environment.
7. If available, repeat the inline installation in private browsing and a second tab. Report these separately; do not substitute them for normal-profile results.

## Acceptance

A row passes only after all required steps have observed results and the exact preview revision is identified. Unsupported capabilities, unavailable devices and missing evidence remain open. A green CI run does not change any physical-device row. No physical device tests have been performed by this commit.
