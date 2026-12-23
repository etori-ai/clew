# Evaluating the assistant's catalogue and model input

Can a person ask in Swedish for a number in a system whose read is initially outside the model's tool list?
Run the same cases before changing the search, prompt or model. The suite uses a synthetic person, in-memory
conversations and a local connector with 27 reads. It neither reads nor changes installation data.

## Two ways to run

From the repository root with its pinned Bun and dependencies, run the deterministic check first.

```sh
bun scripts/assistant-evaluation.ts
```

This runs the real assistant, catalogue, registry, prompt and streaming generator. A scripted responder searches
by the fixture topic, selects the first hit and reports the count the connector returned. It makes no network
request. A green run verifies that flow only. It says nothing about a particular model's ability to choose a tool.

To measure a self-hosted model, supply an OpenAI-compatible base URL and model identifier. For example, with
a local Ollama instance serving a tool-capable model already installed there, run the following command.

```sh
bun scripts/assistant-evaluation.ts --url http://127.0.0.1:11434/v1 --model gpt-oss:20b
```

Only choose a trusted endpoint. In live mode the command sends it the synthetic prompts and tool results, along
with `MODEL_KEY` if present in the environment. Unset that variable for a server that needs no key. The command
refuses redirects. No model is downloaded or selected from a running installation.

## Reading the results

The output is one JSON record per case, then a summary identifying the mode, model and pass count. An unsuccessful
case gives the run a nonzero exit code. Keep the commit, model version, serving configuration and summary together
when comparing live runs. The 55 questions are a narrow regression set, with strict scoring.

- Two questions for each of 27 topics ask for today's or yesterday's count. The model has to search the catalogue,
  select exactly the requested read and pass the correct day. The prompt asks for just the number.
- One unavailable topic asks for the word "saknas". The answer must abstain without running a read.
- `selected`, `args` and `answer` distinguish choice of read, input and answer. A router fallback fails the case.
  The expected answer permits a final full stop and ignores case. Incorrect formatting can fail a correct count.
- Compare `steps`, `peakTools`, `peakRequestBytes`, reported token counts where available, `finish` and
  `elapsedMs`. The suite checks that the catalogue exceeds 25 indexed reads and no step carries more than
  25 tools. It has no writes or real specialists. Mandates, revocation and dispatch have separate tests.

## What the server measures

The [generator](../../apps/server/src/assistant/model.ts) applies a [byte limit](../../apps/server/src/assistant/model-context.ts)
to every serialized model request immediately before transport. This counts the system prompt, history, notes,
catalogue index, active tool definitions, question and results of earlier steps together. Each generation has a
separate meter, including when a title is being generated at the same time.

The initial default is 128 KiB per request with a separate 16 KiB reserve per generation for streamed text,
reasoning deltas and tool arguments across all steps. Exceeding that output allowance aborts the stream before
forwarding the offending delta, records `output-limit` and uses the same fallback path. This bounds what Clew
accepts. It cannot reserve tokens inside the provider or undo work already performed. No provider-specific
token limit is sent. This is an application limit chosen for the first implementation.
A provider's tokenizer, context window and room for generated tokens vary by model. A smaller model can still
reject a request under the byte limit. Compare real usage before tuning the limit.

A step over the limit never reaches the provider. The turn uses the existing model fallback path, preserving
earlier actions. The [model call](../../apps/server/src/assistant/model-call.ts) on the answer and audit row
records `finishReason: "context-limit"`, the largest attempted request (`peakRequestBytes`) and the ceiling
(`requestByteLimit`). These diagnostics contain no prompt, answer or tool input.

The [turn runner](../../apps/server/src/assistant/turn.ts) owns the reservation for a decision, the step sequence
and the turn's reads. Dependency checks keep it away from direct execution and model transport. Run
`bun run deps` and `bun test tests/unit/dependency-rules.test.ts tests/unit/assistant-tool-budget.test.ts`
to check boundaries, including a search whose next step would exceed the limit.
