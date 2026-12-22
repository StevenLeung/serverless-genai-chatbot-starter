# 6. Talking to Bedrock

[Index](README.md) | Previous: [Backend walkthrough](05-backend.md) | Next: [Infrastructure with CDK](07-infrastructure.md)

Amazon Bedrock is the AWS service that hosts foundation models behind a single API. This page explains exactly what the Lambda sends, what comes back, and how to change it.

## The SDK call

```text
client  = BedrockRuntimeClient({ region })
command = InvokeModelWithResponseStreamCommand({
    modelId,
    contentType: "application/json",
    accept: "application/json",
    body: <JSON string>
})
response = await client.send(command)
// response.body is an async iterable of events
```

There are two ways to call a model for a chat:

| API | Behaviour | Used here |
|-----|-----------|-----------|
| `InvokeModel` | Waits, then returns the whole answer | No |
| `InvokeModelWithResponseStream` | Returns events as the model generates them | **Yes** |

AWS also offers the **Converse** and **ConverseStream** APIs, which use one request shape across all model families. This starter uses the model-specific InvokeModel format. See "Swapping the model" below.

## The model ID

Set in `CDK/lib/websocket-api-construct.ts`:

```ts
const MODEL_ID = 'au.anthropic.claude-haiku-4-5-20251001-v1:0';
```

Read it in three parts:

- `au.` is a **cross-region inference profile** prefix. It lets Bedrock route the request to capacity in several Australian regions, which improves availability. Other prefixes exist, such as `us.`, `eu.` and `apac.`. Use the one that matches where you deploy and where your data may be processed.
- `anthropic.claude-haiku-4-5-20251001` is the model family, name and version.
- `-v1:0` is the API revision.

The CDK passes this to the Lambda as the `MODEL_ID` environment variable, so **the model is defined in exactly one place**. Check the current list of available models and inference profiles for your region in the Bedrock console before choosing one, since availability and naming change.

**Model access:** Bedrock models must be enabled for your account and region. If your first request fails with an `AccessDeniedException`, that is the first thing to check. The CDK stack grants IAM permission to invoke, but it cannot enable the model for you.

## The request body

Built by `createModelInput` in `Backend/src/lambda/askHandler.ts`:

```json
{
  "anthropic_version": "bedrock-2023-05-31",
  "system": "You are a helpful assistant in a national IT consultancy. ...",
  "max_tokens": 1024,
  "messages": [
    { "role": "user",      "content": "first question" },
    { "role": "assistant", "content": "first answer" },
    { "role": "user",      "content": "latest question" }
  ]
}
```

| Field | Meaning |
|-------|---------|
| `anthropic_version` | A required constant for Claude models on Bedrock |
| `system` | Standing instructions. Kept separate from the conversation |
| `max_tokens` | Hard cap on the length of the reply. The model stops when it reaches it |
| `messages` | The full conversation. Roles must alternate `user`, `assistant`, `user` and start with `user` |

### Why the whole history is sent every time

The model is stateless. It only knows what is in this one request. "Memory" is an illusion created by resending prior turns. Consequences:

- **Cost grows with conversation length**, because every turn re-sends all prior tokens as input.
- **Latency grows** for the same reason.
- There is a **context window limit**. A very long conversation will eventually be rejected. Production systems trim or summarise old turns.
- The DynamoDB item also has a 400 KB size limit, which a long conversation can reach before the model's context limit does.

### Tokens, in brief

A token is a chunk of text, roughly three quarters of a word in English. Pricing and limits are measured in tokens, separately for input and output. `max_tokens` limits output tokens only.

## The streamed response

`response.body` yields events. Each event has `chunk.bytes`, which is UTF-8 JSON. For Claude, the sequence for one answer looks like this:

```text
{"type":"message_start", "message":{...,"usage":{"input_tokens":123,...}}}
{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}
{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"A cold"}}
{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":" start is"}}
   ... many more deltas ...
{"type":"content_block_stop","index":0}
{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":210}}
{"type":"message_stop", ...}
```

The handler only cares about `delta.text`:

```text
for each event:
    parsed = JSON.parse(decode(event.chunk.bytes))
    if parsed.delta.text exists: forward it
```

Other events have no `delta.text` and are skipped. `message_delta` does have a `delta`, but it holds `stop_reason`, not text.

### Useful things you could read but this code does not

- `stop_reason: "max_tokens"` tells you the answer was truncated. You could append a note such as "(answer shortened)" for the user.
- `usage.input_tokens` and `usage.output_tokens` give exact consumption. Log them to track cost per user.

## What the model sees, in order

1. The **system prompt**: role, tone, Markdown formatting, safety rules, "use the history".
2. The **history**: all prior user and assistant turns from DynamoDB.
3. The **new user message**, already trimmed and HTML-escaped.

## Swapping the model

Changing within the Claude family is usually a one-line CDK edit: change `MODEL_ID`, then redeploy. The request format stays the same.

Changing to a **different family** (Amazon Nova, Meta Llama, and so on) needs code changes, because `InvokeModel` bodies and streaming events differ per family. The comment in `createModelInput` says as much. Two routes:

1. Write a body builder and a chunk parser per family and pick one based on the model ID.
2. Move to `ConverseStreamCommand`, which uses one request and response shape for all supported models. This is generally the better long-term choice for a multi-model app. Check the current Bedrock documentation for which features each model supports through Converse.

Also remember to update the IAM policy if you move off the inference profile and foundation model ARNs used today.

## Where Bedrock features would plug in

The handler already has a clear place for each of these:

| Idea | Where it goes |
|------|---------------|
| Retrieval from a knowledge base (RAG) | Between "load history" and "build model input": fetch relevant passages and add them to the prompt |
| Guardrails | Add the guardrail identifier and version to the invoke request |
| Tool use / agents | Handle `tool_use` content blocks in the stream, run the tool, send the result back as a new turn |
| Prompt caching | Mark the static system prompt as cacheable to cut cost and latency on long conversations |

Verify the current API shape for each feature in the Bedrock documentation before building, as these evolve quickly.

## Troubleshooting Bedrock errors

| Symptom | Likely cause |
|---------|--------------|
| `AccessDeniedException` | Model access not enabled in this region, or IAM policy too narrow |
| `ValidationException` about the model ID | Wrong ID or prefix for the region, or model not offered there |
| `ThrottlingException` | Account quota for that model reached. Retry with back-off or request a quota increase |
| Answer cut off mid sentence | `max_tokens` reached. Raise `MAX_TOKENS` |
| Alternation or "first message must be user" error | History in DynamoDB is malformed, for example after a failed write. Clear the row |

Next: [Infrastructure with CDK](07-infrastructure.md)
