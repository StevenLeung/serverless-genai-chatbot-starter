# 9. Gotchas, limits and exercises

[Index](README.md) | Previous: [Running it locally](08-local-development.md)

This is a starter kit, so some behaviour is deliberately simple. This page lists the sharp edges we found while reading the code, then gives exercises that turn them into learning.

## Known gotchas

Each item names the file where you can see it.

### Conversation and state

1. **Reset does not reset the model's memory.** The Reset button only calls `setMessages([])` in `App.tsx`. The backend still holds the full history in DynamoDB under the same `connectionId`, so the model continues to "remember" the cleared conversation. A real reset needs a new action (for example `{"action":"reset"}`) that deletes the row, or a new connection.
2. **Refreshing the page loses the conversation.** A new socket means a new `connectionId`, and the UI has no way to load the old one. The old row lingers until the TTL expires.
3. **History grows without bound.** `askHandler.ts` sends every prior turn. Cost and latency rise each turn, and eventually the request exceeds the model's context window or DynamoDB's 400 KB item limit.
4. **A failed stream is not saved.** History is written only after a full answer (`askHandler.ts`), so a mid-stream failure drops that turn.
5. **Writes replace the whole item** (`dynamodb.ts`). Two concurrent `ask` messages on one connection would overwrite each other. The UI prevents this by disabling Send while loading, but a script could do it.

### Protocol

6. **`[DONE]` is an in-band sentinel.** It is a plain string in the same channel as answer text. A model reply that is exactly `[DONE]` would end the stream early. Using JSON frames such as `{"type":"chunk","text":"..."}` and `{"type":"done"}` removes the ambiguity and lets you add error and metadata frames.
7. **The `action` must match a route.** A typo sends the message to `$default`, which returns 400, and the browser shows nothing. The spinner stays on.
8. **The Lambda's return value never reaches the browser.** Only `PostToConnection` calls do.
9. **If the Lambda times out, the spinner may never clear.** At 29 seconds there is no chance to send `[DONE]`. The frontend has no client-side timeout.
10. **No reconnect.** If the socket drops, the user must refresh. The readme lists this as an enhancement.
11. **`$disconnect` is never invoked.** The Lambda has a branch for it, but the CDK defines no `$disconnect` route.
12. **Sending to a gone connection fails.** `PostToConnection` throws `GoneException` when the client has left. It is not handled specially.

### Input and model

13. **Input is escaped twice in different ways.** DOMPurify in the browser, then `validator.escape` in the Lambda. The model sees HTML entities such as `&lt;` and `&amp;` for characters like `<` and `&`. This can affect answers about code or maths.
14. **Answers are capped at 1024 tokens by default.** `MAX_TOKENS` is read by the Lambda, but the CDK does not set it, so long answers are cut off.
15. **The model ID encodes a geography.** The `au.` prefix is a cross-region inference profile. If you deploy elsewhere, or the model is retired, update it.
16. **The comment about "non-JSON keep-alive chunks"** in `askHandler.ts` is a little misleading. Bedrock's Claude events are all JSON. Most simply have no `delta.text`, which is why they are skipped. The `try/catch` is a safety net.

### Operations

17. **The authorizer checks signature and issuer only.** It does not check audience (app client), `token_use` or any group. Any valid token from your user pool is accepted.
18. **Bedrock IAM uses wildcards** on inference profiles and foundation models.
19. **API Gateway logging needs a one-off account setting** that the CDK does not apply.
20. **Everything is `DESTROY`.** Great for a classroom, dangerous for real data.
21. **Local and Lambda handlers are duplicated.** Fix a bug in one, fix it in the other.

## Hands-on exercises

Work through these on a branch. Each builds on understanding a specific page. They are ordered roughly from easiest to hardest.

### Observe

**A. Watch the stream.** In browser dev tools, open Network, filter WS, and send a prompt. Count the incoming frames. Predict, then check, how the number changes for a longer answer. *(Page 2, 3)*

**B. Follow one request in CloudWatch.** Deploy, send a message, and find the log lines for that single `connectionId` in the handler's log group. Match each line to a line of code. *(Page 5)*

**C. Inspect the token.** In dev tools, read the `token` query parameter from the WebSocket URL and decode it locally (not on a public website for real accounts). Find `iss`, `exp` and `token_use`. *(Page 4)*

### Modify the prompt and model

**D. Change the personality.** Edit the system prompt in `createModelInput`, restart the local server, and compare answers. Try instructing the model to reply only in rhyming couplets, then remove it.

**E. Raise the token limit.** Set `MAX_TOKENS` in `Backend/.env` locally, then add it to the Lambda environment in `websocket-api-construct.ts`. Verify with a prompt that asks for a long essay.

**F. Show truncation.** Read `stop_reason` from the `message_delta` event. If it is `max_tokens`, append "(answer was shortened)" before sending `[DONE]`. *(Page 6)*

### Fix a gotcha

**G. Make Reset real.** Add an `ask`-style route called `reset` that deletes the DynamoDB row for the connection. Add the route in CDK, handle it in `index.ts`, add a `deleteMessageHistory` function, and call it from the Reset button. *(Gotcha 1)*

**H. Bound the history.** Keep only the last N turns when building `createModelInput`, making sure the first message is still a `user` message. Write a unit test for it. *(Gotcha 3)*

**I. Structured frames.** Replace the `[DONE]` string with JSON messages (`chunk`, `done`, `error`). Update `WebSocketClient` usage, the local server and `onmessage`. *(Gotcha 6)*

**J. Handle gone connections.** Catch `GoneException` in `WebSocketClient.ts` and stop streaming cleanly. *(Gotcha 12)*

**K. Client-side timeout.** If no frame arrives for 35 seconds after sending, clear `loading` and show an error. *(Gotcha 9)*

### Extend

**L. Reconnect.** Implement automatic reconnection with exponential back-off in `App.tsx`. Remember the token may have expired, so fetch a fresh one each time.

**M. Tighten the authorizer.** Verify `aud` equals your app client ID and `token_use` equals `id`. Pass the client ID in as an environment variable from the CDK stack. *(Gotcha 17)*

**N. Switch to the Converse API.** Replace `InvokeModelWithResponseStreamCommand` with `ConverseStreamCommand`. Try a second model family without changing the rest of the code. *(Page 6)*

**O. Add retrieval.** Before building the model input, look up a few relevant paragraphs from a small document set (or a Bedrock Knowledge Base) and add them to the system prompt as context.

**P. Add Bedrock Guardrails.** Create a guardrail in the console, pass its ID and version in the request, and test with a prompt it should block.

**Q. Remove the sign-in for local work.** Add a build-time flag that skips `<Authenticator>` when `API` points at `localhost`, so developers can work offline with just the local server. Make sure it cannot be enabled in a production build.

## Questions to test your understanding

1. Why can the Lambda not simply `return` the model's answer to the browser?
2. Where is the user's identity checked, and why is it not checked again on `ask`?
3. If you send the same question twice in one session, why might the second answer differ and what does the model actually receive?
4. What would break if you removed `ConsistentRead: true`?
5. Why are AWS SDK clients created outside the handler function?
6. If two browser tabs are open, do they share a conversation? Why or why not?
7. What is the cost impact of a 50 turn conversation compared with a 5 turn one?
8. What would you need to change to make this multi-model (Claude and Nova)?

**Suggested answers**

1. For WebSocket APIs the integration response is not delivered to the client as a message. Only calls to the connection's management API push data, and streaming needs many pushes.
2. At `$connect`, by the Lambda authorizer. A socket cannot exist without passing it, and the `connectionId` ties later messages to that authorised connection.
3. Models are non-deterministic, and the second request also includes the first Q and A in history, so the prompt is different.
4. A fast follow-up request could read a stale history and omit the last turn.
5. Warm invocations reuse the client and its connections, which saves setup time on every call.
6. No. Each tab has its own socket, so its own `connectionId` and DynamoDB row.
7. Input tokens grow with every turn because all prior turns are resent, so total cost grows roughly with the square of the number of turns.
8. A body builder and chunk parser per family, or a move to the Converse API, plus IAM updates.

[Back to the index](README.md)
