# serverless-genai-chatbot-starter

This repository contains a full-stack Generative AI Chatbot solution using AWS CDK, a TypeScript/Node.js backend, and a React/TypeScript frontend. The solution demonstrates secure, scalable, and modern cloud-native architecture for real-time chat with LLM integration (e.g., Amazon Bedrock Claude).

---

## Solution Structure

- **.github/**: GitHub Actions workflow for CI/CD deployment.
- **CDK/**: AWS infrastructure as code (IaC) using AWS CDK (TypeScript). Provisions Cognito authentication, API Gateway WebSocket, Lambda, DynamoDB, S3 (for static hosting), and CloudFront.
- **Backend/**: Node.js/TypeScript backend for Lambda and local development. Handles WebSocket events, LLM integration, and authorization.
- **Frontend/**: React + TypeScript SPA with AWS Amplify Auth, Material UI, and real-time chat via WebSocket.

---

## Quick Start

### Prerequisites
- Node.js 18+ and NPM
- TypeScript
- AWS Account 
- AWS CLI configured
- AWS CDK v2 installed globally (`npm install -g aws-cdk`)
- (Optional) WSL for Windows users

### Run Locally
The commands use unix like systems which may not work on Windows systems. Use WSL or adapt accordingly.

#### 1. Backend
```sh
cd Backend
npm install
npm run start
```

#### 2. Frontend
```sh
cd Frontend
npm install
npm run dev
```

### Build and Deploy to AWS
#### 1. Backend
```sh
cd Backend
npm install
npm run build
```

#### 2. Frontend
```sh
cd Frontend
npm install
npm run build
```

Always build the Backend and Frontend before deploying the CDK stack to ensure the latest assets are uploaded.
#### 3. Deploy Infrastructure
```sh
cd CDK
npm install
npm run build
npx cdk deploy
```

---

## Project Details

The solution is set to destroy on stack deletion, ensuring no resources are left behind.
This is ideal for development and testing environments. 
For production use, consider modifying the CDK stack to retain resources as needed.

### CDK (Infrastructure)
- **Cognito User Pool**: Secure authentication (MFA required).
- **API Gateway WebSocket**: Real-time chat API, Lambda integration.
- **Lambda Functions**: A WebSocket handler routes events, a worker Lambda makes the LLM call and streams the reply, and an authorizer checks JWTs.
- **DynamoDB**: Stores chat history.
- **S3 + CloudFront**: Hosts the frontend SPA securely.

### Backend
- **src/lambda/**: Lambda handler for WebSocket events (`ask`, `$connect`, `$disconnect`). The `ask` route starts the worker and returns straight away.
- **src/worker/**: Worker Lambda, invoked asynchronously. Calls Bedrock and streams the reply to the client over the WebSocket. It is not behind API Gateway, so it is not held to the 29 second integration timeout, only to its own Lambda timeout (5 minutes, set in the CDK).
- **src/failure/**: On-failure destination for the worker. If the worker fails every attempt (a timeout, for example), it tells the client and sends `[DONE]` so the UI does not wait forever.
- **src/authorizer/**: Custom Lambda authorizer for WebSocket API (JWT validation).
- **src/local-server/**: Local Express server for development/testing.
- **LLM Integration**: Uses AWS Bedrock SDK for Claude (or other models).

### Frontend
- **React + Vite + TypeScript**
- **Material UI**: Modern UI components.
- **AWS Amplify Auth**: Cognito authentication (MFA enforced).
- **WebSocket**: Real-time chat with backend.
- **ReactMarkdown**: Renders markdown responses from LLM.

---

## Security
- Frontend is served via CloudFront with HTTPS.
- Frontend is protected by Cognito authentication.
- All API access is authenticated via Cognito JWT.
- WebSocket API is protected by a Lambda authorizer.
- MFA is required for all users.
- To report a vulnerability, see [`SECURITY.md`](SECURITY.md) (GitHub private vulnerability reporting).

---

## Setup
- Application falls back to `ap-southeast-2`, adjust accordingly to your preferred region.
- The LLM Model used is configured in the CDK and this configuration cascades to lambda via environment variables
  so LLM model is defined only once in the project and can be changed without code changes.
- To change the LLM model or prompts:
  - Modify the model ID in `CDK/lib/websocket-api-construct.ts` where the environment variables are set.
- Update LLM model or prompt logic in `Backend/src/lambda/askHandler.ts`.
  - Running Backend locally will need `MODEL_ID` in .env
- Adjust infrastructure in `CDK/lib/cdk-stack.ts` and `websocket-api-construct.ts`.
- Modify UI/UX in `Frontend/src/`.
  - Copy and rename `awsExports.sample.ts` to `awsExports.ts`, then edit the configuration
- Use AWS CLI to set CloudWatch Logs role ARN for API Gateway, but this setup is not automated in the CDK code.
  Create an IAM role with the AWSAPIGatewayPushToCloudWatchLogs policy.
  Set the CloudWatch Logs role ARN for API Gateway using the AWS CLI, Use its ARN in the command below.
  ``` bash 
  aws apigateway update-account --patch-operations op=replace,path=/cloudwatchRoleArn,value=arn:aws:iam::<ACCOUNT_ID>:role/<ROLE_NAME>
  ```

---

## CI/CD & GitHub Actions

This project includes a GitHub Actions workflow for automated CI/CD, located at `.github/workflows/ci.yml`. Changes that only touch documentation (`*.md`, `LICENSE`, `.gitignore`, `ci-role/`, `.github/dependabot.yml`, `.github/ISSUE_TEMPLATE/`) skip the build and deploy. A small `changes` job (a few seconds, no checkout) lists the changed files through the GitHub API and the other jobs are skipped when nothing but documentation changed. A change that mixes docs with code still runs everything, and if the file list can't be fetched it also runs everything. The workflow is deliberately not filtered at the trigger: a skipped job reports as passed, so you can require these checks in a branch ruleset without docs-only pull requests waiting forever. To change what counts as documentation, edit `is_doc()` in the `changes` job.

It has two jobs:

**`build`** runs on every push and pull request. It has no AWS credentials, so it is safe for untrusted code such as fork pull requests.
- Installs dependencies (npm downloads are cached, keyed on the three lockfiles) and builds the backend.
- Synthesizes the CDK stack.
- Builds the frontend against the sample config.
- On a deployable push, uploads the synthesized CDK output (`cdk.out`) for the deploy job to reuse.

**`deploy`** runs only on a push to `master`, after `build` passes, and is the only job that touches AWS.
- **Dependency installs first, without scripts**: The CDK and frontend dependencies are installed before AWS credentials are configured, with `npm ci --ignore-scripts`, so no dependency install script ever runs with the credentials in its environment. This closes the install-script route only: the CDK CLI and the frontend build still run with the credentials (see the notes in [`ci-role/README.md`](ci-role/README.md)).
- **Infrastructure as Code**: Deploys the CDK stack from the `cdk.out` the build job produced, so the backend is not rebuilt and the app is not synthesized twice. What is deployed is exactly what was built and tested.
- **Frontend Deployment**: Retrieves configuration from AWS SSM, builds the frontend, and syncs the build to the S3 bucket provisioned by CDK. The frontend is built again here, not reused from the build job, because its config (Cognito IDs and the WebSocket URL) only exists once the stack is deployed.
- **CloudFront Invalidation**: Automatically invalidates the CloudFront cache to ensure users get the latest frontend assets.
- **Job summary**: On success, writes the live frontend URL (plus stack, region and commit) to the run's summary page, so you can open the site straight from the Actions run.

### AWS access (OIDC)
Deployment authenticates with short-lived GitHub OIDC credentials, so no AWS access keys need to be stored.
The deploy role trusts only this repository's `master` branch, matched by the repository's numeric owner and repo IDs, so pull requests, forks and a re-created repository of the same name cannot assume it.
See [`ci-role/README.md`](ci-role/README.md) to create the deploy role once (it also covers troubleshooting and a caveat about the broad power of the CDK execution role), then set these repository variables (Settings, Secrets and variables, Actions):
- Variable `DEPLOY_ENABLED`: set to `true` to switch deploys on.
- Variable `STACK_NAME`: the name of the CDK stack. The deploy role is expected to be named `<STACK_NAME>-github-deploy`, which is what `ci-role/oidc-role.yml` creates.
- Secret `AWS_ACCOUNT_ID`: the 12-digit account ID. It is a secret, not a variable, so GitHub masks it everywhere in the Actions logs, which are public on a public repository. The workflow builds the role ARN from it.

The `deploy` job only runs when `DEPLOY_ENABLED` is `true`, so forks and unconfigured repositories get a skipped deploy, not a failed one. No AWS access keys are stored or supported.

---

## Possible Enhancements
- Frontend
  - If connection is closed, implement reconnection logic on the frontend.
  - Add conversation list/history UI.
  - Add debounce to frontend for streaming messages to reduce rerenders.
- Backend
  - Websocket throttling and rate limiting. Note that websockets do not natively support rate limiting like REST APIs.
  - Backend could utilise other bedrock features like guardrails, knowledge bases, APIs etc.
- CI/CD
  - Add staging to CDK and GitHub Actions for testing before production deployment.
  - Load the frontend's Cognito and WebSocket config at runtime (for example a `config.json` written to the bucket) instead of baking it in at build time. The frontend could then be built once and reused by the deploy job.
---

## How To Contact
For questions or support, please open an issue in this repository. Pull requests are closed to outside contributors, see [`CONTRIBUTING.md`](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md). To report a security problem, use [`SECURITY.md`](SECURITY.md).

- [My LinkedIn Profile](https://www.linkedin.com/in/stevenwleung/)
- [My Blog](https://stevenwleung.com)

## License
MIT, see [LICENSE](LICENSE).
