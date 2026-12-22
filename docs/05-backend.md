# 5. Backend walkthrough

[Index](README.md) | Previous: [Authentication and security](04-authentication-and-security.md) | Next: [Talking to Bedrock](06-bedrock.md)

The production backend is four small TypeScript files in `Backend/src/lambda/`, bundled by esbuild into `Backend/dist/lambda/index.js`. The authorizer is bundled separately into `dist/authorizer/`.

```text
Backend/src/lambda/
  index.ts           router: which route was called?
  askHandler.ts      the main logic for "ask"
  dynamodb.ts        get and save conversation history
  WebSocketClient.ts send text back to one connection
```

## Build

```text
npm run build
  -> esbuild finds every src/**/index.ts except src/local-server
  -> bundles each with its dependencies into dist/<folder>/index.js
```

So `src/lambda/index.ts` becomes `dist/lambda/index.js` and `src/authorizer/index.ts` becomes `dist/authorizer/index.js`. The CDK points each Lambda at those folders with `lambda.Code.fromAsset('../Backend/dist/...')`, and sets the handler to `index.handler`. **This is why the backend must be built before `cdk deploy`.** The file must be named `index` and export `handler`.

## `index.ts`: the router

```text
exports.handler = async (event):
    try:
        { routeKey, connectionId } = event.requestContext
        switch routeKey:
            "$connect", "$disconnect": log, return 200
            "ask":                     await askHandler(event); return 200
            default:                   return 400
    catch error:
        log it
        return 500
```

One Lambda serves every route. That keeps the starter simple. As the app grows you could split routes into separate Lambdas, so each has its own permissions, memory and timeout.

Remember that for a WebSocket API the status code returned here does not reach the browser. It is useful for logs and metrics only. User-visible output is always sent via `PostToConnection`.

## `askHandler.ts`: the main logic

### Module scope (runs once per cold start)

```text
MODEL_ID, AWS_REGION, MAX_TOKENS = process.env
bedrock = new BedrockRuntimeClient({ region: AWS_REGION })
```

AWS clients are created **outside** the handler so warm invocations reuse them and their connections. `AWS_REGION` is set automatically by Lambda. `MODEL_ID` is set by the CDK.

### `validateMaxTokens`

```text
validateMaxTokens(value):
    if value is undefined: return 1024
    n = Number(value)
    if n is a positive integer: return n
    return 1024
```

Environment variables are strings, and a typo must not crash the request, so this converts safely and falls back to 1024. Note that the CDK does not currently set `MAX_TOKENS`, so the default of 1024 applies unless you add it. 1024 tokens is roughly 700 to 800 words, and longer answers will be cut off mid sentence.

### `createModelInput`

Builds the Bedrock request object (model ID, content types and a JSON body containing the system prompt, `max_tokens` and `messages`). It is exported so the local server reuses exactly the same prompt and format. Details on [page 6](06-bedrock.md).

### `askHandler`, step by step

```text
askHandler(event):
    { domainName, stage, connectionId } = event.requestContext
    apiGw = new WebSocketClient(domainName, stage)

    try:
        if no MODEL_ID:
            apiGw.send(connectionId, "**Error:** MODEL_ID is not set ...")
            apiGw.send(connectionId, "[DONE]")
            return

        prompt  = JSON.parse(event.body).data
        clean   = escape(trim(prompt))
        history = await getMessageHistory(connectionId)       // DynamoDB read
        history.push({ role: "user", content: clean })
        input   = createModelInput(MODEL_ID, history, validateMaxTokens(MAX_TOKENS))

        response = await bedrock.send(new InvokeModelWithResponseStreamCommand(input))

        chunks = []
        for await each event in response.body:
            if event.chunk.bytes:
                data = decode(event.chunk.bytes)
                try:
                    parsed = JSON.parse(data)
                    if parsed.delta.text:
                        await apiGw.send(connectionId, parsed.delta.text)
                        chunks.push(parsed.delta.text)
                catch: log and ignore

        history.push({ role: "assistant", content: chunks.join("") })
        await saveMessageHistory(connectionId, history)       // DynamoDB write
        await apiGw.send(connectionId, "[DONE]")

    catch err:
        log err
        apiGw.send(connectionId, "**Error:** Unable to get response ...")
        apiGw.send(connectionId, "[DONE]")
```

Things to notice:

1. **Errors are sent to the user, not thrown.** The handler always finishes with `[DONE]`, so the UI never hangs on a handled failure.
2. **Generic error text.** The detailed error goes to CloudWatch Logs, not the browser. The local server, by contrast, sends `err.message` to the client, which is fine on a laptop but not in production.
3. **`await` on every forward.** The Lambda waits for each `PostToConnection` before reading the next chunk. That preserves order and gives natural back-pressure.
4. **History is saved only after a complete answer.** If an error happens mid-stream, the user's question and the partial answer are not persisted.
5. **Partial chunks are never half-parsed.** Each Bedrock event is a complete JSON document, so `JSON.parse` per event is safe.

## `dynamodb.ts`: conversation memory

### Table design

| Attribute | Type | Meaning |
|-----------|------|---------|
| `connectionId` | String, **partition key** | One row per WebSocket connection |
| `messages` | List of Strings | Each entry is `JSON.stringify({role, content})` |
| `ttl` | Number | Unix timestamp (seconds). DynamoDB deletes the row after this time |

One row holds the whole conversation. There is no sort key.

### Read

```text
getMessageHistory(connectionId):
    item = GetItem(table, key={connectionId}, ConsistentRead=true)
    if item has messages: return messages.map(JSON.parse)
    return []
```

`ConsistentRead: true` matters. A user can send a second question right after the first answer finishes, and an eventually consistent read could return the previous version of the history, silently dropping the last turn.

### Write

```text
saveMessageHistory(connectionId, history):
    PutItem {
        connectionId,
        messages: history.map(JSON.stringify),
        ttl: now + 7 days
    }
```

`PutItem` **replaces** the whole item. That is fine here because only one request per connection runs at a time (the UI disables Send while loading).

### TTL behaves like this

TTL deletion is a background process. Expired items are usually removed within a few days of expiry but not at the exact second, and the 7 days is reset on every message. The table environment variable is `CONVERSATION_HISTORY_TABLE`, added by the CDK stack.

## `WebSocketClient.ts`: replying to the browser

```text
class WebSocketClient:
    constructor(domainName, stage):
        client = ApiGatewayManagementApiClient({ endpoint: "https://{domainName}/{stage}" })

    postToConnectionAsync(connectionId, message):
        if no connectionId: throw
        client.send( PostToConnectionCommand({ ConnectionId, Data: bytes(message) }) )
```

The endpoint is built from the **current request's** `domainName` and `stage`, so the code works unchanged in any stage or region.

If a client has already disconnected, `PostToConnection` fails with a `GoneException` (HTTP 410). In this starter that would land in the `catch` block, and the attempt to send the error message would fail too. A production version would catch `GoneException` and stop quietly.

## Exercise: read the logs

After deploying, open CloudWatch Logs for the handler Lambda and send a message. You should see, in order:

```text
ask route invoked by connection: <id>
Getting message history for connection: <id>
Invoking Bedrock model with prompt received from client.
Received response from Bedrock model.
Response streaming completed.
Saving message history for connection: <id>
ask route completed for connection: <id>
```

Matching these lines to the code is a quick way to confirm you understand the flow.

Next: [Talking to Bedrock](06-bedrock.md)
