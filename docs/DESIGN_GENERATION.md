# Conversation-aware design drafts

Generate Design requires sign-in and always uses local Qwen. The Chat model
checkbox does not change generation. There is no automatic cloud or template
fallback. Retrieval is off by default because the deployed embedding provider
may be remote. Defaults are one refinement cycle, four agent iterations, and a
validation threshold of 85.

Generation includes recent ordinary conversation messages marked for context,
not generated design reports or reasoning: up to 12 messages, 4,000 characters
per message, and 16,000 total characters. The current request is limited to 2,000
characters. A notice identifies omitted history. Raw images/PDFs are not sent to
generation: first use Chat to extract requirements, then remove the attachment
and generate from that conversation.

On an existing saved design, explicitly choose **Refine as new draft** to use
that saved design as a source. The backend copies it into a new saved draft;
the original is never overwritten. Unsaved canvas changes are not included.
Leave the choice unchecked to create an unrelated new draft.

Progress shows stages, attempts, and validation scores, never model reasoning.
**Stop generation** sends an authenticated cancellation request and shows
**Stopping…**, while keeping the original stream open until a terminal error or
complete event confirms the result. If the run ID has not arrived yet, the stop
request is queued until the first progress event identifies the run. This lets
an in-flight database save deliver its confirmed draft ID before cancellation.
A completed save may win the race with cancellation; the UI reports that result
instead of claiming it was cancelled. A failed cancellation request can be
retried without closing the generation stream. Failure or cancellation preserves the
composer and last saved draft link. Once a draft is saved, its link and counts
are kept in this tab's session storage, scoped to the signed-in user, and
restored after reload. Prompts, conversation, and credentials are not stored
there. The last saved draft may predate the current attempt; it remains a
review-required draft, not proof the current request finished.

Generated records remain owner-only after validation. Canvas reads and My
designs list requests wait for authentication to settle and forward the signed-in
bearer token; save, title update, delete, and thumbnail upload do the same.
Anonymous reads still support public legacy designs. Local Canvas autosave
keys are scoped to the viewer, and opening any saved design rechecks backend
access before restoring that viewer's cached edits. Old unscoped cache entries
are not trusted or deleted. Late read responses cannot restore a previous
identity's Canvas/list. Thumbnail reads forward optional bearer authentication
through the same-origin proxy and are private/no-store, not publicly cacheable.
Canvas editing remains local until the existing Save action writes the record.

A complete response must have a valid result contract. End-of-stream without a
complete event is a failure, even if a draft was saved. Criteria are met only
when the result is validated, checks passed, the actual score meets the metadata
threshold, the metadata agrees, and no missing requirements or gaps remain.
All missing requirements, gaps, and recommendations are shown. Even a validated
draft requires human review; no production-readiness guarantee is made.

## Streaming boundary

`POST /api/design-generation` is a same-origin streaming proxy. Set server-only
`LLM_SERVICE_URL` to the trusted backend base URL. It forwards the caller's
Authorization bearer header to the fixed
`/api/v1/agent/generate-design/stream` endpoint. Cookies/query parameters are not
authentication, and clients cannot choose an upstream URL, model, or provider
credentials. Redirects are rejected and normal TLS verification is preserved.
Non-success upstream responses produce explicit sanitized HTTP failures.
`POST /api/design-generation/runs/:runId/cancel` uses the same boundary to call
the fixed backend cancellation endpoint. It forwards only the caller's bearer
header and a validated run ID, never a caller-provided body or upstream URL.
Cancellation acknowledgements are not treated as terminal generation results.
Caller disconnect and response-stream cancellation abort the upstream, including
before its first SSE frame; these teardown aborts are reserved for unmount,
identity reset, and network teardown, not the explicit Stop action.
SSE is forwarded incrementally without buffering
the complete generation.

Focused, network-mocked checks:

```sh
node --test tests/design-access.test.mjs tests/generate-design.test.mjs tests/design-generation-stream.test.mjs tests/chat-stream.test.mjs tests/chat-attachments.test.mjs
npx tsc --noEmit --incremental false
```

## Non-regression evaluation standard

Any significant change to non-deterministic components (planner/validator prompts,
RAG corpus/retrieval, inference models, or generation orchestration) must be
evaluated across multiple domains and recorded in
[DESIGN_GENERATION_EVALS.md](./DESIGN_GENERATION_EVALS.md) with exact prompt,
model/corpus/`llm-service` versions, durations, critical-check pass/fail, and
independent rubric scores to verify improvement rather than silent regression.
