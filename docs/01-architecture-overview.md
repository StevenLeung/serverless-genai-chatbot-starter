# 1. Architecture overview

[Index](README.md) | Next: [The life of a question](02-request-lifecycle.md)

## The big picture

```mermaid
flowchart LR
    U([User in browser])
    CF[CloudFront]
    S3[(S3 bucket<br/>static site)]
    COG[Cognito<br/>User Pool]
    APIGW[API Gateway<br/>WebSocket API]
    AUTH[Lambda<br/>authorizer]
    FN[Lambda<br/>default handler]
    DDB[(DynamoDB<br/>conversation history)]
    BR[Amazon Bedrock<br/>Claude model]
    SSM[(SSM Parameter<br/>frontend config)]

    U -- "1. load the app (HTTPS)" --> CF --> S3
    U -- "2. sign in (SRP + MFA)" --> COG
    U -- "3. wss://...?token=JWT" --> APIGW
    APIGW -- "validate token on $connect" --> AUTH
    AUTH -. "fetch public keys (JWKS)" .-> COG
    U -- "4. {action: ask, data}" --> APIGW
    APIGW -- "invoke" --> FN
    FN <--> DDB
    FN -- "5. InvokeModelWithResponseStream" --> BR
    FN -- "6. PostToConnection (each chunk)" --> APIGW
    APIGW -- "streamed text" --> U
    SSM -. "read at deploy time by CI" .-> S3
```

## Components and their jobs

| Component | Job | Defined in |
|-----------|-----|-----------|
| **S3 + CloudFront** | Hosts the compiled React app. S3 is private, CloudFront reads it through Origin Access Control and forces HTTPS | `CDK/lib/cdk-stack.ts` |
| **Cognito User Pool** | Holds users, enforces password rules and mandatory TOTP MFA, issues JWTs | `CDK/lib/cdk-stack.ts` |
| **API Gateway (WebSocket)** | Keeps a long-lived two-way connection with each browser and routes messages to Lambda by action name | `CDK/lib/websocket-api-construct.ts` |
| **Authorizer Lambda** | Runs once when a connection opens. Verifies the JWT signature and issuer, then allows or denies the connection | `Backend/src/authorizer/index.ts` |
| **Default handler Lambda** | Handles `$connect`, `$disconnect` and `ask`. Talks to DynamoDB, Bedrock and back to the socket | `Backend/src/lambda/` |
| **DynamoDB** | Stores each connection's conversation history, with a 7 day TTL | `CDK/lib/cdk-stack.ts`, `Backend/src/lambda/dynamodb.ts` |
| **Amazon Bedrock** | Hosts the foundation model (Claude Haiku 4.5 by default) and streams tokens back | `Backend/src/lambda/askHandler.ts` |
| **SSM Parameter Store** | Holds the frontend's Cognito IDs and WebSocket URL so CI can build the app against the deployed stack | `CDK/lib/cdk-stack.ts` |

## Why these choices

**Why a WebSocket and not plain HTTP?** An LLM answer takes seconds to produce. If the browser had to wait for a normal HTTP response, the user would stare at a spinner and then see the whole answer at once. A WebSocket lets the server push text as it is generated, so the answer appears word by word. It is the same experience as ChatGPT or Claude.ai.

**Why Lambda?** Chat traffic is bursty. Lambda scales to zero when nobody is chatting and costs nothing at rest. The trade-off is that Lambda is stateless, which leads to the next point.

**Why DynamoDB for history?** Each message arrives as a separate Lambda invocation, and any invocation may run on a different container. Conversation memory therefore cannot live in a variable. It must be stored somewhere shared. DynamoDB is cheap, fast and has built-in expiry (TTL).

**Why a custom authorizer?** Browsers cannot set an `Authorization` header when opening a WebSocket. The token travels as a query string parameter instead, and a Lambda authorizer reads it from there. See [page 4](04-authentication-and-security.md).

**Why does the Lambda call API Gateway back?** With a WebSocket API, the Lambda's return value is not delivered to the browser the way an HTTP response would be. To push data to the client, your code calls the API Gateway management API (`PostToConnection`) with the connection's ID. That is the only way to stream.

## Two key ideas to hold onto

### 1. A WebSocket "connection" is the user session

API Gateway assigns every open WebSocket a `connectionId`. This ID is:

- how the Lambda knows **who to reply to**, and
- the **primary key** in DynamoDB for conversation history.

Close the tab, refresh the page or lose the network and you get a new `connectionId`, which means a fresh, empty conversation. The old history sits in DynamoDB until the TTL removes it.

### 2. Auth happens once, at connect time

The JWT is checked only on `$connect`. After that, messages on the open socket are not individually authenticated. The `ask` and `$default` routes are configured with `authorizationType: 'NONE'`, which is safe only because a socket cannot exist without passing `$connect` first. Keep this in mind if you ever add routes.

## What is deliberately not here

This is a starter kit. It does not include rate limiting, reconnection logic, conversation lists, guardrails, retrieval from a knowledge base, or an asynchronous job queue. The readme lists these under "Possible Enhancements", and [page 9](09-gotchas-and-exercises.md) turns several into exercises.

Next: [The life of a question](02-request-lifecycle.md)
