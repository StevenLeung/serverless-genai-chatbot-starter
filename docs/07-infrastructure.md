# 7. Infrastructure with CDK

[Index](README.md) | Previous: [Talking to Bedrock](06-bedrock.md) | Next: [Running it locally](08-local-development.md)

The AWS CDK lets you describe infrastructure in TypeScript. `cdk deploy` turns that into a CloudFormation stack. Everything here lives in `CDK/`.

## Entry point

`CDK/bin/cdk.ts`:

```text
STACK_NAME = process.env.STACK_NAME   // required, throws if missing
app = new App()
new CdkStack(app, STACK_NAME)
```

The stack name comes from an environment variable so CI and local deploys can use different names. Locally: `STACK_NAME=MyChatbot npx cdk deploy`.

## Two files, two levels

| File | Contains |
|------|----------|
| `lib/cdk-stack.ts` | The top level stack: Cognito, S3, CloudFront, DynamoDB, SSM, and the wiring between them |
| `lib/websocket-api-construct.ts` | A reusable **construct** that groups everything about the WebSocket API: both Lambdas, the API, routes, authorizer, stage, logging and IAM |

Splitting the WebSocket pieces into their own construct keeps the main stack readable.

## Resources, grouped as in the code

### Authentication (`cdk-stack.ts`)

| Resource | Notes |
|----------|-------|
| `UserPool` | Email sign in, MFA required (TOTP), 12 char passwords, no self sign up |
| `UserPoolClient` | Public client (no secret) used by the browser |

### Frontend hosting (`cdk-stack.ts`)

| Resource | Notes |
|----------|-------|
| `s3.Bucket` | Private, `autoDeleteObjects: true` so `cdk destroy` works |
| `cloudfront.Distribution` | Uses Origin Access Control to read S3, redirects to HTTPS, default object `index.html` |
| Outputs | Bucket name, CloudFront domain, distribution ID. CI uses these to upload and invalidate |

### Data (`cdk-stack.ts`)

```text
DynamoDB table:
    partition key: connectionId (String)
    billing:       pay per request
    TTL attribute: "ttl"
```

### WebSocket API (`websocket-api-construct.ts`)

```mermaid
flowchart LR
    API["WsApi<br/>protocol: WEBSOCKET<br/>routeSelection: $request.body.action"]
    C["$connect route<br/>authorizer: CUSTOM"]
    A["ask route<br/>no auth"]
    D["$default route<br/>no auth"]
    AZ["Authorizer Lambda"]
    FN["Handler Lambda"]
    API --> C --> AZ
    C --> FN
    API --> A --> FN
    API --> D --> FN
```

| Resource | Notes |
|----------|-------|
| `CfnApi` | `protocolType: 'WEBSOCKET'` and `routeSelectionExpression: '$request.body.action'` so the JSON `action` field picks the route |
| Authorizer Lambda | Gets the Cognito issuer URL as `ISSUER` |
| Handler Lambda | Gets `MODEL_ID`, and `CONVERSATION_HISTORY_TABLE` (added by the stack) |
| `CfnAuthorizer` | Type `REQUEST`, reads the token from `route.request.querystring.token` |
| `CfnIntegration` | `AWS_PROXY` to the handler Lambda. The raw event is passed straight through |
| Routes | `$connect` (with authorizer), `ask`, `$default` |
| `CfnStage` | Named `dev`, auto deploy, access logs to a CloudWatch log group |
| Lambda permissions | `addPermission` lets `apigateway.amazonaws.com` invoke each Lambda |

These use the low level `Cfn*` constructs, which map one to one to CloudFormation. They are more verbose than the higher level constructs but expose every setting.

### Timeouts

```ts
const WEBSOCKET_LAMBDA_TIMEOUT = cdk.Duration.seconds(29);
```

API Gateway enforces a hard 29 second integration timeout. A longer Lambda timeout would not help, because API Gateway gives up first. For long generations, the readme suggests decoupling work from the socket (for example with SQS).

### Runtime

`lambda.Runtime.NODEJS_22_X`. Use the newest runtime your region supports, and note that old runtimes are eventually deprecated.

### IAM added in code

| Statement | Reason |
|-----------|--------|
| `execute-api:ManageConnections` on `.../dev/POST/@connections/*` | Lets the handler push data to clients |
| `bedrock:InvokeModel*` on inference profiles and foundation models | Lets the handler call the model |
| `conversationHistoryTable.grantReadWriteData(fn)` | Lets the handler use DynamoDB |

## How the pieces are connected

Several values flow between resources at deploy time. Following them is a good way to understand CDK.

```text
userPool.userPoolProviderUrl ──► authorizerFn env ISSUER
                              (the authorizer validates tokens from this issuer)

conversationHistoryTable.tableName ──► handlerFn env CONVERSATION_HISTORY_TABLE
conversationHistoryTable ──grantReadWriteData──► handlerFn IAM role

wsApi.endpoint (wss URL + /dev) ──┐
userPool.userPoolId              ─┼──► SSM parameter /<stack>/frontend/config (JSON)
userPoolClient.userPoolClientId ──┘          │
                                             ▼
                          CI reads it, writes Frontend/src/awsExports.ts, builds the SPA
```

## One manual step: API Gateway logging

API Gateway needs an account-level IAM role before it can write access logs. The CDK does not create it. The readme has the one-off `aws apigateway update-account` command. Until that is done, stage logging does not work, and deploys can fail when the stage enables logging without the account role configured.

## Safe defaults for training, unsafe for production

```ts
const GLOBAL_REMOVAL_POLICY = cdk.RemovalPolicy.DESTROY;
```

This means `cdk destroy` deletes the user pool, bucket contents and table, with no recovery. It is ideal for a sandbox and wrong for production. Use `RETAIN` (or per-environment settings) when it matters.

## Useful commands

```sh
cd CDK
npm install
npm run build          # compile the TypeScript
STACK_NAME=MyChatbot npx cdk synth    # generate CloudFormation, deploys nothing
STACK_NAME=MyChatbot npx cdk diff     # show what would change
STACK_NAME=MyChatbot npx cdk deploy   # deploy (build Backend and Frontend first)
STACK_NAME=MyChatbot npx cdk destroy  # delete everything
```

Always run `cdk diff` before `cdk deploy` against any account you care about. Read the diff, especially IAM changes and anything marked as a replacement.

## Order of operations for a deploy

1. `Backend`: `npm run build` creates `dist/lambda` and `dist/authorizer`.
2. `CDK`: `cdk deploy` packages those folders and creates the stack.
3. Read the outputs: CloudFront URL, WebSocket endpoint, SSM parameter name.
4. `Frontend`: create `awsExports.ts` from the SSM values, then `npm run build`.
5. Upload `Frontend/dist` to the bucket and invalidate CloudFront.
6. Create a Cognito user in the console. Sign in, set up MFA, chat.

GitHub Actions automates steps 1 to 5. See the readme's CI/CD section.

Next: [Running it locally](08-local-development.md)
