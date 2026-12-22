# 2. The life of a question

[Index](README.md) | Previous: [Architecture overview](01-architecture-overview.md) | Next: [Frontend walkthrough](03-frontend.md)

This page follows one prompt, "What is a Lambda cold start?", through every hop. Each step shows pseudo code, then the real file. If you understand this page, you understand the system.

## Sequence at a glance

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant FE as React app (App.tsx)
    participant COG as Cognito
    participant GW as API Gateway (WebSocket)
    participant AZ as Authorizer Lambda
    participant FN as Handler Lambda
    participant DB as DynamoDB
    participant BR as Bedrock

    Note over User,GW: Phase A: sign in and connect (once per page load)
    User->>FE: Open site, enter email, password, MFA code
    FE->>COG: Sign in (Amplify)
    COG-->>FE: ID token (JWT)
    FE->>GW: Open wss://...?token=JWT
    GW->>AZ: $connect with token
    AZ->>COG: Fetch public keys (cached)
    AZ-->>GW: Allow policy
    GW->>FN: $connect event
    FN-->>GW: 200 OK
    GW-->>FE: Connection open (connectionId assigned)

    Note over User,BR: Phase B: ask a question (every message)
    User->>FE: Types question, presses Enter
    FE->>GW: {"action":"ask","data":"What is a cold start?"}
    GW->>FN: Invoke with routeKey=ask, connectionId, body
    FN->>DB: Get history for connectionId
    DB-->>FN: Previous messages (or empty)
    FN->>BR: InvokeModelWithResponseStream (system + history + new question)
    loop For each streamed chunk
        BR-->>FN: content_block_delta with a few tokens
        FN->>GW: PostToConnection(connectionId, text)
        GW-->>FE: text chunk
        FE->>User: Append to the answer on screen
    end
    FN->>DB: Save updated history (7 day TTL)
    FN->>GW: PostToConnection(connectionId, "[DONE]")
    GW-->>FE: [DONE]
    FE->>User: Spinner off, input re-enabled
```

## Phase A: sign in and connect

This happens once when the page loads. It matters because it produces the `connectionId` and proves identity.

### Step 1. The app is gated by sign-in

```text
render <Authenticator>
    if user is not signed in:
        show Cognito login form (email, password, then TOTP MFA code)
    else:
        render <Chat>
```

Real code: `Frontend/src/App.tsx`, the `App` component at the bottom. `<Authenticator hideSignUp>` comes from AWS Amplify UI. Because `<Chat>` only renders after sign-in, a valid session always exists by the time Chat mounts.

### Step 2. Chat mounts and opens the socket

```text
on Chat mount:
    session = fetchAuthSession()
    token   = session.idToken
    if token:
        socket = new WebSocket(API_URL + "?token=" + token)
        socket.onopen    -> connected = true
        socket.onmessage -> append text to last bot message, or stop loading on "[DONE]"
        socket.onclose   -> connected = false, show error if unclean
```

Real code: the first `useEffect` and `initializeWebSocket` in `App.tsx`. Why a query string? Browsers cannot attach custom headers to a WebSocket handshake. See [page 4](04-authentication-and-security.md).

### Step 3. API Gateway asks the authorizer

```text
on $connect:
    API Gateway calls authorizer Lambda with the token from ?token=
    authorizer:
        token = read from query string (or Authorization header)
        key   = fetch Cognito public key matching the token's "kid" header
        verify signature (RS256) and issuer
        return Allow policy, or Deny policy on any failure
```

Real code: `Backend/src/authorizer/index.ts`. A Deny makes API Gateway reject the handshake, so the browser's `onclose` fires and no connection exists.

### Step 4. `$connect` reaches the handler

```text
handler(event):
    routeKey, connectionId = event.requestContext
    if routeKey is "$connect" or "$disconnect": log it, return 200
```

Real code: `Backend/src/lambda/index.ts`. Nothing is stored at connect time. The connection simply exists, and the UI flips `connected` to true so the input box becomes usable.

## Phase B: one question

### Step 5. The user sends a message

```text
sendMessage():
    if socket is not open: show "connection not established", stop
    clean   = DOMPurify.sanitize(input)
    add { user: clean, bot: "" } to the message list      // empty bot slot to fill as text streams in
    loading = true
    socket.send( JSON { action: "ask", data: clean } )
```

Real code: `sendMessage` in `App.tsx`. Two details to notice:

1. The payload has an **`action`** field. API Gateway's `routeSelectionExpression` is `$request.body.action`, so this value picks the route. If you rename it, the message goes to `$default` and fails.
2. The UI adds an **empty bot message** straight away. Streamed text is appended to the last item in the list.

### Step 6. API Gateway routes to Lambda

API Gateway reads `action`, finds the route named `ask`, and invokes the handler Lambda with an event shaped roughly like this (trimmed):

```json
{
  "requestContext": {
    "routeKey": "ask",
    "connectionId": "abc123=",
    "domainName": "xyz.execute-api.ap-southeast-2.amazonaws.com",
    "stage": "dev"
  },
  "body": "{\"action\":\"ask\",\"data\":\"What is a Lambda cold start?\"}"
}
```

Note that `body` is a **string**, so the handler has to `JSON.parse` it. `domainName` and `stage` are what the handler needs to build the URL for sending replies.

Real code: `Backend/src/lambda/index.ts` switches on `routeKey` and calls `askHandler(event)` for `ask`.

### Step 7. The handler prepares the prompt

```text
askHandler(event):
    apiGw = new WebSocketClient(domainName, stage)

    if MODEL_ID is not set:
        send "**Error:** MODEL_ID is not set", send "[DONE]", return

    prompt    = JSON.parse(event.body).data
    prompt    = escape(trim(prompt))                  // validator library
    history   = DynamoDB.get(connectionId) or []
    history.push({ role: "user", content: prompt })
    input     = buildModelInput(MODEL_ID, history, maxTokens)
```

Real code: `Backend/src/lambda/askHandler.ts`, `askHandler`, `createModelInput` and `validateMaxTokens`, plus `Backend/src/lambda/dynamodb.ts`.

What `buildModelInput` produces, as the request to Bedrock:

```json
{
  "modelId": "au.anthropic.claude-haiku-4-5-20251001-v1:0",
  "contentType": "application/json",
  "accept": "application/json",
  "body": {
    "anthropic_version": "bedrock-2023-05-31",
    "system": "You are a helpful assistant in a national IT consultancy. ...",
    "max_tokens": 1024,
    "messages": [
      { "role": "user", "content": "Hi" },
      { "role": "assistant", "content": "Hello! How can I help?" },
      { "role": "user", "content": "What is a Lambda cold start?" }
    ]
  }
}
```

The model has **no memory of its own**. The entire conversation is sent again on every request. That is why history must be stored.

### Step 8. Bedrock streams the answer back

```text
response = bedrock.send( InvokeModelWithResponseStream(input) )
chunks = []
for each event in response.body:                        // async iterator
    text = decode(event.chunk.bytes) -> JSON
    if text.delta.text exists:
        apiGw.postToConnection(connectionId, text.delta.text)   // forward immediately
        chunks.push(text.delta.text)
fullAnswer = chunks.join("")
history.push({ role: "assistant", content: fullAnswer })
```

Real code: the `for await` loop in `askHandler.ts`. Bedrock emits several event types (message start, content block start, deltas, message stop). Only the `content_block_delta` events carry text, in the shape `{"delta":{"type":"text_delta","text":"A cold"}}`. The code forwards only those. Everything else is skipped because `delta.text` is absent.

Each forward is a call to `PostToConnection`:

```text
postToConnection(connectionId, message):
    API Gateway Management API  POST  https://{domain}/{stage}/@connections/{connectionId}
    body = message bytes
```

Real code: `Backend/src/lambda/WebSocketClient.ts`. This requires the IAM permission `execute-api:ManageConnections`, granted in the CDK.

### Step 9. The browser renders chunks as they arrive

```text
socket.onmessage(event):
    if event.data == "[DONE]":
        loading = false
    else:
        lastMessage.bot = lastMessage.bot + event.data     // append
        re-render Markdown
```

Real code: `ws.current.onmessage` in `App.tsx`. The bot text is rendered with `ReactMarkdown`, so lists, code blocks and headings from the model display properly even while half-finished.

### Step 10. Save and finish

```text
DynamoDB.put({
    connectionId,
    messages: history,
    ttl: now + 7 days
})
apiGw.postToConnection(connectionId, "[DONE]")
return { statusCode: 200 }
```

Real code: the end of `askHandler`, and `saveMessageHistory` in `dynamodb.ts`.

`[DONE]` is a **convention invented by this project**, not part of the WebSocket protocol. The frontend and backend both agree that this exact string means "the answer is complete". If the model ever literally output `[DONE]` as its entire chunk, the UI would stop early, which is one reason a structured JSON envelope is a good improvement (see [page 9](09-gotchas-and-exercises.md)).

## What happens when something goes wrong

| Failure | Where it is caught | What the user sees |
|---------|--------------------|--------------------|
| Missing or invalid token | Authorizer returns Deny | Connection never opens. Input stays on "Connecting..." |
| `MODEL_ID` env var missing | Top of `askHandler` | `**Error:** MODEL_ID is not set...` then `[DONE]` |
| Bedrock or DynamoDB error | `catch` in `askHandler` | `**Error:** Unable to get response from backend...` then `[DONE]` |
| Lambda exceeds 29 seconds | API Gateway / Lambda timeout | Partial answer, and the spinner may never clear |
| Socket dropped unexpectedly | `onclose` with `wasClean` false | "Server unexpectedly ended the connection. Please refresh" |
| Unknown action | `default` branch of the router | 400 returned, nothing shown (the Lambda return value does not reach the browser) |

The pattern for handled errors is always the same: send a readable message, then send `[DONE]` so the UI recovers.

## The same journey, compressed

```text
Browser                    API Gateway           Handler Lambda               DynamoDB    Bedrock
   | --connect?token=JWT--> |                          |                          |           |
   |                        |--authorizer validates--> |                          |           |
   | <-----open------------ |                          |                          |           |
   | --{ask, question}----> |--invoke(ask,connId)----> |--get(connId)-----------> |           |
   |                        |                          | <----history------------ |           |
   |                        |                          |--stream(system+history)---------------> |
   | <--chunk-------------- | <--PostToConnection----- | <--delta-------------------------------- |
   | <--chunk-------------- | <--PostToConnection----- | <--delta-------------------------------- |
   |                        |                          |--put(connId, history)--> |           |
   | <--[DONE]------------- | <--PostToConnection----- |                          |           |
```

Next: [Frontend walkthrough](03-frontend.md)
