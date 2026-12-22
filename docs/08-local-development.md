# 8. Running it locally

[Index](README.md) | Previous: [Infrastructure with CDK](07-infrastructure.md) | Next: [Gotchas, limits and exercises](09-gotchas-and-exercises.md)

You can run the chat on your laptop without deploying the WebSocket API, Lambda or DynamoDB. The local server stands in for all of them and calls Bedrock directly.

## What runs where

```mermaid
flowchart LR
    B([Browser<br/>localhost:5173]) -- "ws://localhost:4000" --> L[Local Express + ws server<br/>Backend/src/local-server]
    L -- "your AWS credentials" --> BR[Amazon Bedrock]
    B -. "sign in still uses a real Cognito pool" .-> C[Cognito]
```

| Concern | In AWS | Locally |
|---------|--------|---------|
| WebSocket endpoint | API Gateway | `ws` library on an Express HTTP server, port 4000 |
| Routing (`action: ask`) | API Gateway route selection | Not needed. Every message is treated as a prompt |
| Auth on connect | Lambda authorizer | **None**. The token in the URL is ignored |
| Handler logic | `src/lambda/askHandler.ts` | `src/local-server/Bedrock-WebSocket.ts` (a near copy) |
| Sending replies | `PostToConnection` | `ws.send(...)` |
| Conversation history | DynamoDB, keyed by `connectionId` | An in-memory `Map`, keyed by the socket object |
| Model call credentials | Lambda execution role | Your local AWS credentials (profile, SSO or environment variables) |

## Setup

### 1. Bedrock access and credentials

- Make sure your AWS CLI session is valid and has permission to invoke the model. For example, run `aws sts get-caller-identity` to confirm who you are.
- Make sure the model is enabled for your account in your chosen region.

### 2. Backend environment file

Create `Backend/.env`:

```text
MODEL_ID=au.anthropic.claude-haiku-4-5-20251001-v1:0
AWS_REGION=ap-southeast-2
# optional
MAX_TOKENS=2048
```

`dotenv` loads this when the server starts. `Backend/.gitignore` already excludes `.env`, so it will not be committed. If `AWS_REGION` is not set, the local Bedrock client falls back to `ap-southeast-2`.

### 3. Start the backend

```sh
cd Backend
npm install
npm run start       # ts-node-dev src/local-server/index.ts, restarts on change
```

You should see `Server running on http://localhost:4000` and later `BedrockWebSocket initialized`.

### 4. Frontend config and start

```sh
cd Frontend
cp src/awsExports.sample.ts src/awsExports.ts
# set API to 'ws://localhost:4000' (already the sample default)
# set Cognito userPoolId and userPoolClientId to a real pool
npm install
npm run dev
```

**Important:** the sign-in screen still talks to a real Cognito user pool, so you need a deployed pool (or one you created by hand) with a user and MFA set up. Only the chat backend is local. If you want to work with no AWS sign-in at all, you would need to bypass `<Authenticator>`, which is an exercise on [page 9](09-gotchas-and-exercises.md).

## How the local server works

### `local-server/index.ts`

```text
load .env
app = express() with helmet, cors, json
server = http.createServer(app)
server.listen(4000, then: BedrockWebSocket(server))
```

`helmet` adds secure HTTP headers and `cors` lets the Vite dev server call it. The WebSocket server attaches to the same HTTP server, so one port serves both.

### `local-server/Bedrock-WebSocket.ts`

```text
histories = new Map()                       // socket -> messages

wss.on("connection", ws):
    histories[ws] = []
    ws.on("message", raw):
        prompt  = JSON.parse(raw).data
        clean   = escape(trim(prompt))
        history = histories[ws]; push user message
        input   = createModelInput(MODEL_ID, history, maxTokens)   // shared with Lambda code
        stream  = bedrock.send(InvokeModelWithResponseStream(input))
        for each delta.text: ws.send(text)
        push assistant message; ws.send("[DONE]")
    ws.on("close"): delete histories[ws]
```

Because `createModelInput` and `validateMaxTokens` are imported from `lambda/askHandler.ts`, your prompt and model format changes take effect in both places. The conversation loop itself is **duplicated**, so a fix to one must be copied to the other.

The file's own header says its code quality is "more for tutorial purposes". Compare it with `askHandler.ts`. The two are deliberately similar so you can see the Lambda version is the same idea plus DynamoDB and `PostToConnection`.

## The mock server: test the UI with no AWS at all

`local-server/Mock-WebSocket.ts` streams a canned Markdown document in chunks every 750 ms and then sends `[DONE]`. It is **not wired in by default**. To try it, temporarily change `local-server/index.ts`:

```ts
// import BedrockWebSocket from "./Bedrock-WebSocket";
import BedrockWebSocket from "./Mock-WebSocket";
```

It is handy for working on the streaming and Markdown rendering without spending tokens. Restore the import before committing.

## Things that differ from production (so you are not surprised)

- No authorizer: anyone who can reach port 4000 can chat. It is for localhost only. Do not expose it on a network.
- History is lost when the server restarts, and each browser tab is its own conversation.
- Errors include the raw Bedrock message in the chat. Production returns a generic message.
- There is no 29 second API Gateway limit, so long answers that would time out in AWS can work locally. Test long prompts against the deployed stack too.
- `$connect`, `$disconnect` and routing are not exercised, so bugs in the `action` name or CDK routes will not show up locally.

## Debugging checklist

| Symptom | Check |
|---------|-------|
| Placeholder stays on "Connecting..." | Is the backend running on port 4000? Does `API` in `awsExports.ts` match? |
| `MODEL_ID is not set` in chat | `Backend/.env` missing or the server was not restarted |
| `AccessDeniedException` in chat | Model not enabled in the region, or credentials lack permission |
| Credentials or token expired errors | Re-authenticate your AWS session, then restart the server |
| Sign in page errors | `userPoolId` or `userPoolClientId` wrong in `awsExports.ts` |

Next: [Gotchas, limits and exercises](09-gotchas-and-exercises.md)
