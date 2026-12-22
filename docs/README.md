# Training Guide: How This Chatbot Works, Start to Finish

This guide teaches you how the whole stack works by following a single question from the browser, through AWS, to Amazon Bedrock, and back again as a streamed answer. It is written for developers who are new to serverless, WebSockets or generative AI on AWS.

Every page explains the real code in this repository with pseudo code first, then points you at the actual file. Read the pages in order the first time, then use them as a reference.

## Reading order

| # | Page | What you will learn |
|---|------|---------------------|
| 1 | [Architecture overview](01-architecture-overview.md) | The moving parts, why each exists, and how they connect |
| 2 | [The life of a question](02-request-lifecycle.md) | **Start here if you read only one page.** One prompt, every hop, in order |
| 3 | [Frontend walkthrough](03-frontend.md) | React, Amplify sign-in, the WebSocket, and how streamed text reaches the screen |
| 4 | [Authentication and security](04-authentication-and-security.md) | Cognito, the JWT, the Lambda authorizer, input handling and IAM |
| 5 | [Backend walkthrough](05-backend.md) | The Lambda router, `askHandler`, DynamoDB history and posting back to the socket |
| 6 | [Talking to Bedrock](06-bedrock.md) | Model IDs, the request body, streaming events and how to swap models |
| 7 | [Infrastructure with CDK](07-infrastructure.md) | What the CDK stack creates and how the pieces are wired |
| 8 | [Running it locally](08-local-development.md) | The local server, the mock server and what differs from AWS |
| 9 | [Gotchas, limits and exercises](09-gotchas-and-exercises.md) | Known sharp edges in this starter kit, plus hands-on tasks |

## The whole thing in one paragraph

A signed-in user types a question. The React app sends it over a WebSocket to API Gateway as `{"action":"ask","data":"..."}`. API Gateway routes the `ask` action to a Lambda function. The Lambda loads the conversation so far from DynamoDB, appends the new question, and calls Amazon Bedrock with a streaming request. As Bedrock produces text, the Lambda forwards each piece back down the same WebSocket using API Gateway's management API. The browser appends each piece to the message on screen. When Bedrock finishes, the Lambda saves the updated conversation to DynamoDB and sends a final `[DONE]` marker so the UI knows to stop the spinner.

## Repository map

```text
Frontend/                 React + Vite + TypeScript single page app
  src/App.tsx             Sign-in gate, chat UI, WebSocket client
  src/awsExports.sample.ts  Config template (Cognito IDs, WebSocket URL)
  src/components/         Error boundary and error modal
Backend/
  src/lambda/             Production handler (runs in AWS Lambda)
    index.ts              Entry point, routes by routeKey
    askHandler.ts         Prompt -> Bedrock -> stream back
    dynamodb.ts           Read and write conversation history
    WebSocketClient.ts    Thin wrapper over PostToConnection
  src/authorizer/         Lambda authorizer that validates the Cognito JWT
  src/local-server/       Express + ws server for local development
CDK/                      Infrastructure as code (TypeScript)
  lib/cdk-stack.ts        Cognito, S3, CloudFront, DynamoDB, SSM
  lib/websocket-api-construct.ts  API Gateway WebSocket, Lambdas, IAM
.github/workflows/ci.yml  Build and deploy pipeline
ci-role/                  One-off OIDC role for GitHub Actions deploys
```

## Conventions used in these pages

- **Pseudo code** blocks are simplified. They keep the logic and drop the logging, types and error plumbing.
- **Real code** is referenced as `path/to/file.ts` so you can open it alongside the page.
- **Gotcha** callouts mark behaviour that surprises people. They are collected again on [page 9](09-gotchas-and-exercises.md).
- Diagrams use Mermaid, which GitHub renders directly in the browser.

## Before you start

You do not need an AWS account to read these pages. You do need one to deploy, plus Bedrock model access enabled in your chosen region. The top-level [readme](../readme.md) covers prerequisites and deployment.
