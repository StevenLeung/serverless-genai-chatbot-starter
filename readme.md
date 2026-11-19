# SampleGenAiChatbot Solution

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

This project includes a GitHub Actions workflow for automated CI/CD, located at `.github/workflows/ci.yml`. The workflow runs on every push to `master` and pull requests, and automates the following:

- **Build Backend**: Installs dependencies and builds the backend.
- **Build Frontend**: Installs dependencies and builds the frontend.
- **Infrastructure as Code**: Installs AWS CDK, synthesizes, and deploys the stack.
- **Frontend Deployment**: Retrieves configuration from AWS SSM, builds the frontend, and syncs the build to the S3 bucket provisioned by CDK.
- **CloudFront Invalidation**: Automatically invalidates the CloudFront cache to ensure users get the latest frontend assets.

### Secrets Required
- `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` from your AWS account must be set in your GitHub repository secrets for deployment.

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
---

## How To Contact
For questions or support, please open an issue in this repository.

- [My LinkedIn Profile](https://www.linkedin.com/in/stevenwleung/)
- [My Blog](https://stevenwleung.com)

## License
MIT
