# 3. Frontend walkthrough

[Index](README.md) | Previous: [The life of a question](02-request-lifecycle.md) | Next: [Authentication and security](04-authentication-and-security.md)

The frontend is a React 19 + Vite + TypeScript single page app. Almost all of the logic is in one file, `Frontend/src/App.tsx`, which makes it easy to read top to bottom.

## Component tree

```text
main.tsx
 └─ <StrictMode>
     └─ <ErrorBoundary>            catches render crashes, shows <ErrorModal>
         └─ <App>
             └─ <Authenticator>    Amplify sign-in gate (sign-up hidden)
                 └─ <Chat>         the chat screen, receives signOut()
```

- `main.tsx` mounts the app and wraps it in an `ErrorBoundary`.
- `ErrorBoundary.tsx` is a class component (error boundaries must be classes). On a crash it shows `ErrorModal` with the real error message on `localhost` and a generic one elsewhere, so production does not leak internals.
- `App` renders `<Authenticator hideSignUp>`. Users are created by an administrator in Cognito, not by self sign-up.
- `Chat` only renders once the user is signed in. The comment at the top of `Chat` explains why: the Cognito session must exist before the WebSocket opens.

## Configuration

`Frontend/src/awsExports.ts` is **not committed**. You create it by copying `awsExports.sample.ts`:

```ts
const awsExports = {
  Auth: { Cognito: { userPoolId: '...', userPoolClientId: '...' } },
  API: 'ws://localhost:4000'      // or wss://<api-id>.execute-api.<region>.amazonaws.com/dev
};
```

At the top of `App.tsx`:

```text
Amplify.configure({ Auth })     // tells Amplify which Cognito pool to use
API = the WebSocket URL
```

In CI, the real values are read from the SSM parameter the CDK stack writes, and the file is generated before `npm run build`. This is why the frontend is built twice in the pipeline (once against the sample config to prove it compiles, once against real values to ship).

## State in `Chat`

| State | Type | Purpose |
|-------|------|---------|
| `messages` | `{ user: string; bot: string }[]` | The on-screen conversation. Each entry is one user prompt plus the bot reply being built |
| `input` | `string` | The text box contents |
| `loading` | `boolean` | True from send until `[DONE]`. Disables the send button and shows a spinner |
| `connected` | `boolean` | True while the socket is open. Controls the placeholder and send button |
| `ws` | `useRef<WebSocket>` | Holds the socket. A ref, not state, because changing it must not re-render |
| `messagesEndRef` | `useRef<div>` | An empty div at the bottom, used to scroll to the newest text |

## Opening the socket

```text
useEffect(on mount):
    token = (await fetchAuthSession()).tokens.idToken
    if token: initializeWebSocket(token)

    cleanup (on unmount):
        socket.close()
        socket = null
```

`initializeWebSocket` guards against double initialisation (`if ws.current !== null return`), because React `StrictMode` runs effects twice in development. The cleanup function closes and clears the socket so the second run starts cleanly.

Four handlers are attached:

| Handler | Behaviour |
|---------|-----------|
| `onopen` | `connected = true` |
| `onerror` | Logs to the console |
| `onclose` | `connected = false`. If the close was not clean, append a message asking the user to refresh |
| `onmessage` | The streaming logic, below |

## Receiving a stream

This is the heart of the frontend.

```text
onmessage(event):
    if event.data == "[DONE]":
        loading = false
    else:
        messages = messages with the LAST item's bot text += event.data
```

The code uses the functional form of `setMessages(prev => ...)` so that rapid-fire chunks always build on the latest state rather than a stale copy. It replaces only the final element and leaves earlier messages untouched.

This works because `sendMessage` adds `{ user, bot: '' }` **before** sending. There is always a last item ready to receive text.

## Sending a message

```text
sendMessage():
    if socket missing or not OPEN:
        show "Unable to send message: connection not established"
        return
    clean = DOMPurify.sanitize(input)
    input = ""
    messages += { user: clean, bot: "" }
    loading = true
    socket.send( JSON.stringify({ action: "ask", data: clean }) )
```

Triggered by the Send button or by pressing Enter (when not loading and the input is not blank).

`DOMPurify.sanitize` strips dangerous HTML. It is a defence in depth measure, since React already escapes text it renders. See [page 4](04-authentication-and-security.md) for how this interacts with backend escaping.

## Rendering

- **User messages**: plain `Typography` inside a blue bubble aligned right.
- **Bot messages**: `<ReactMarkdown>{m.bot}</ReactMarkdown>` inside a grey bubble aligned left. Markdown rendering is why the system prompt asks the model to use Markdown.
- **Auto scroll**: a `useEffect` on `messages` calls `scrollIntoView` on the bottom marker.
- **Layout**: fixed header (with Logout), scrollable message panel, fixed footer with the input, Send and Reset buttons. All styling uses Material UI's `sx` prop.

Error-style messages from the system (for example "connection not established") are added as entries with an empty `user` string, which the renderer displays as a left-aligned bot bubble.

## Buttons

| Button | What it does | What it does **not** do |
|--------|--------------|-------------------------|
| Send | Sends the prompt | |
| Reset (circular arrow) | Clears `messages` on screen | It does **not** clear the history in DynamoDB. See [page 9](09-gotchas-and-exercises.md) |
| Logout | Calls Amplify `signOut()` and clears local state | It does not close the socket explicitly. The unmount cleanup does |

## Trace it yourself

1. Run the app locally ([page 8](08-local-development.md)).
2. Open the browser dev tools, Network tab, filter by WS, and click the connection.
3. Send a message. Watch the Messages pane: one outgoing frame (`{"action":"ask",...}`), then many small incoming frames, then `[DONE]`.

Seeing the raw frames is the fastest way to understand streaming.

Next: [Authentication and security](04-authentication-and-security.md)
