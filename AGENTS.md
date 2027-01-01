# Agent instructions

## Repository overview

`collaboration-app` (`chronos-canvas`) is the Next.js + React Konva frontend for the `nighutlabs.dev` System Design Canvas platform, streaming AI chat with RAG/attachments, and stock analysis dashboard.

- `app/`: Next.js App Router pages (`design/`, `mydesigns/`, `account/`, `login/`, `stockAnalysis/`) and server routes/actions (`app/api/`, `app/actions/`).
- `components/`: Canvas (`CanvasTool.tsx`, `DraggableObject.tsx`, `ConnectionRenderer.tsx`, `DesignGroupRenderer.tsx`), chat (`ChatSidebar.tsx`, `PDFUploadButton.tsx`), auth, and `QuantDashboard.tsx`.
- `lib/`: State and client/server helpers (`canvasReducer.ts`, `schemaTransform.ts`, `designCanvasLoad.ts`, `designGeneration.ts`, `chatStream.ts`, `chatAttachments.ts`, `supabaseClient.ts`, `supabaseServer.ts`, `stockAnalysis.ts`).
- `tests/`: Node built-in test runner suites (`*.test.mjs`) covering chat streams, attachments, design access, and design generation streams.

## Upstream services and contracts

Server routes proxy to three backend services via `DESIGN_SERVICE_URL` (port `3000`), `LLM_SERVICE_URL` (port `3002`), and `QUANT_SERVICE_URL` (port `3000` in-cluster, `3004` local).

- Preserve component mechanisms, context, and connection metadata through canvas load/save (`lib/schemaTransform.ts`, `lib/designCanvasLoad.ts`) — coordinate schema changes with `design-service` and `llm-service`.
- Preserve truthful SSE chat and generation lifecycle events (`retrieving -> sending -> waiting -> responding`, sources, `[DONE]`) in `lib/chatStream.ts` and `lib/designGeneration.ts`.
- **Non-deterministic quality gate:** Whenever making significant changes to design-generation prompts, RAG retrieval, inference models, or generation flows, evaluate across multiple benchmark domains and log before/after versions, outcomes, critical checks, and independent rubric scores in `docs/DESIGN_GENERATION_EVALS.md` so changes demonstrably improve quality instead of regressing.
- Auth uses hosted Supabase (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`). Never pass a Supabase service-role or secret key into public frontend build args.

## Commands and verification

- Dev server: `npm run dev` (or use the `local-collab-stack` skill via `homelab-harness/homelab/run-local-collaboration.sh` to port-forward `lab` backends).
- Build and lint: `npm run build` and `npm run lint`.
- Unit tests: `node --test tests/*.test.mjs` (no `npm test` script is defined in `package.json`).

## Guardrails

- **Do not run `npm run force-push` or `scripts/deploy.sh` without explicit owner approval.** That script pushes Docker Hub images and commits directly to `fleet-infra` (`production`), whereas the live homelab deployment is pinned by immutable GHCR digest in `homelab-infrastructure/clusters/homelab/apps/collaboration-app.yaml` (`lab` namespace). Use the `deploy-platform-service` skill for deployments.
- Do not commit Next.js build artifacts or local `.env.local` changes.

<!-- portable-secret-safety:start -->
## Credential and diagnostic safety

- Never print credentials, environment dumps, Kubernetes Secret values, private
  keys, authentication headers, or credential-bearing URLs. Do not read them to
  visible tool output, logs, artifacts, screenshots, chat, or exception renderers.
- Keep secrets only in process memory or an approved secret store. Never put real
  secrets literally in arguments, commands, source, tests, shell history, URLs,
  temporary reports, or tracked files. Use private stdin or approved process-local
  retrieval; use synthetic, non-working canaries in tests.
- Never run `printenv`, `set -x`, or `kubectl get secret -o yaml/json` to visible
  output. Do not dump SDK responses, headers, request bodies, or raw exceptions.
  Catch expected errors at the retrieval/SDK/transport boundary and replace them
  with fixed sanitized diagnostics **before** a tool or exception can render them.
- Obtain approval before credential retrieval, even if it appears safely captured.
  Validate access, presence, identity, and expiration without displaying values.
  Avoid reading credential files through tools whose results are visible.
- Browser snapshots, accessibility trees, and DOM dumps can expose password-field
  values. Never inspect a populated login form. Wait for the owner's private login
  and confirm authentication with narrow, noncredential selectors, not a full-page
  snapshot, DOM dump, or populated form inspection.
- Verify exact plaintext **and base64** credential bytes are absent from tracked
  content and every outgoing commit. Use private process-to-process stdin, never
  literal credentials in command arguments. The approved `verify-exact` tool
  accepts the exact bytes on stdin and emits only a fixed pass/fail message.
- Do not bypass scanners/hooks/CI, use verification-disable switches, or add
  allowlists, inline suppressions, baselines, or exclusions to make findings pass.
  Fix findings; do not silently suppress legacy findings. Preserve existing
  security checks and hook chains.
- If accidental exposure occurs, stop the affected operation, disclose the event
  without repeating the value, and coordinate revocation/rotation and cleanup.
  Deleting a visible line does not revoke a credential or remove Git history.

These instructions and the local preToolUse heuristic are defense in depth, not
a guarantee. Hook discovery requires a trusted repository and a supported client.
Unsupported clients, arbitrary code, encoded commands, external integrations, and
tool results can still expose credentials. No output-redaction API is assumed.

### Activate blocking Git hooks on each machine

Git does not activate cloned client hooks automatically. After owner approval, install Python 3.9+, POSIX Git and Gitleaks 8.30.1, then run:

```sh
python3 .github/secret-guardrails/guardrails.py install --chain-existing --repo /absolute/path/to/this/repository
python3 .github/secret-guardrails/guardrails.py doctor --repo /absolute/path/to/this/repository
```

This changes the executing user's global Git hooks configuration and preserves existing supported hook chains. Windows Git-hook installation is unsupported; do not claim coverage there. Copilot repository hooks require folder trust and a supported client. CI independently scans outgoing commits with immutable trusted policy; never bypass it.
<!-- portable-secret-safety:end -->
