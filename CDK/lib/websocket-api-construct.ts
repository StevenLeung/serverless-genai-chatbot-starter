import {Construct} from 'constructs';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as destinations from 'aws-cdk-lib/aws-lambda-destinations';
import * as apigatewayv2 from 'aws-cdk-lib/aws-apigatewayv2';
import {aws_iam, Stack} from "aws-cdk-lib";
import * as logs from 'aws-cdk-lib/aws-logs';
import * as cdk from 'aws-cdk-lib/core';

export interface WebsocketApiConstructProps {
    userPoolProviderUrl: string;
}

export class WebsocketApiConstruct extends Construct {

    public endpoint: string;
    public lambdaHandlerFn: lambda.Function;
    public askWorkerFn: lambda.Function;

    constructor(scope: Construct, id: string, props: WebsocketApiConstructProps) {
        super(scope, id);

        const {userPoolProviderUrl} = props;

        const {region, account} = Stack.of(this);

        const MODEL_ID = 'au.anthropic.claude-haiku-4-5-20251001-v1:0';

        // Set the Lambda timeout to 29 seconds, not 30 seconds, if your WebSocket API Gateway integration is involved.
        // API Gateway has a hard 29-second integration timeout—if your Lambda runs longer,
        // the client will get a timeout error even if Lambda is set to 30 seconds.
        const WEBSOCKET_LAMBDA_TIMEOUT = cdk.Duration.seconds(29);

        // Timeout for the worker Lambda that streams the reply. Raise it (up to 15 minutes) if replies can run longer.
        const ASK_WORKER_TIMEOUT = cdk.Duration.minutes(5);

        // This was written for Node 22, but use the latest available runtime in your region
        const NODE_RUN_TIME = lambda.Runtime.NODEJS_22_X;

        // 1. Lambda functions
        const authorizerFn = new lambda.Function(this, 'WebSocketAuthorizer', {
            runtime: NODE_RUN_TIME,
            handler: 'index.handler',
            environment: {ISSUER: userPoolProviderUrl},
            code: lambda.Code.fromAsset('../Backend/dist/authorizer'),
            timeout: WEBSOCKET_LAMBDA_TIMEOUT,
        });

        // The worker does the slow part (streaming from Bedrock). It is invoked asynchronously by the
        // default handler, not by API Gateway, so the 29 second limit does not apply, only this timeout.
        // Lambda allows up to 15 minutes.
        this.askWorkerFn = new lambda.Function(this, 'AskWorker', {
            runtime: NODE_RUN_TIME,
            handler: 'index.handler',
            code: lambda.Code.fromAsset('../Backend/dist/worker'),
            environment: {MODEL_ID},
            timeout: ASK_WORKER_TIMEOUT,
        });

        // Runs when the worker fails every attempt, including when it hits its timeout, which the worker cannot
        // report itself because Lambda has stopped it. Tells the client so the UI does not wait forever for [DONE].
        const askFailureFn = new lambda.Function(this, 'AskFailureNotifier', {
            runtime: NODE_RUN_TIME,
            handler: 'index.handler',
            code: lambda.Code.fromAsset('../Backend/dist/failure'),
            timeout: WEBSOCKET_LAMBDA_TIMEOUT,
        });

        // Asynchronous invokes are retried twice by default. A retry would stream the reply to the client again,
        // so turn retries off and let the worker report its own errors to the client.
        // Anything the worker cannot report (a timeout, for example) goes to the on-failure destination.
        this.askWorkerFn.configureAsyncInvoke({
            retryAttempts: 0,
            onFailure: new destinations.LambdaDestination(askFailureFn),
        });

        // The default handler only routes requests and hands 'ask' to the worker, so it returns well inside 29 seconds
        this.lambdaHandlerFn = new lambda.Function(this, 'WebSocketDefaultHandler', {
            runtime: NODE_RUN_TIME,
            handler: 'index.handler',
            code: lambda.Code.fromAsset('../Backend/dist/lambda'),
            environment: {WORKER_FUNCTION_NAME: this.askWorkerFn.functionName},
            timeout: WEBSOCKET_LAMBDA_TIMEOUT,
        });
        this.askWorkerFn.grantInvoke(this.lambdaHandlerFn);

        // 2. WebSocket API
        const wsApi = new apigatewayv2.CfnApi(this, 'WsApi', {
            name: 'MyWsApi',
            protocolType: 'WEBSOCKET',
            routeSelectionExpression: '$request.body.action',
        });

        // Grant permission for API Gateway to invoke the authorizer Lambda
        authorizerFn.addPermission('AllowApiGatewayInvoke', {
            principal: new aws_iam.ServicePrincipal('apigateway.amazonaws.com'),
            action: 'lambda:InvokeFunction',
            sourceArn: `arn:aws:execute-api:${region}:${account}:${wsApi.ref}/*`,
        });

        // 3. Lambda authorizer for WebSocket
        const wsAuthorizer = new apigatewayv2.CfnAuthorizer(this, 'WsAuthorizer', {
            apiId: wsApi.ref,
            authorizerType: 'REQUEST',
            name: 'MyWsLambdaAuthorizer',
            authorizerUri: `arn:aws:apigateway:${region}:lambda:path/2015-03-31/functions/${authorizerFn.functionArn}/invocations`,
            identitySource: [
                'route.request.querystring.token',
            ], // Extract token from query string parameter 'token', can only use query string in WebSocket APIs
        });

        // Grant API Gateway permission to invoke the default handler Lambda
        this.lambdaHandlerFn.addPermission('AllowApiGatewayInvokeDefault', {
            principal: new aws_iam.ServicePrincipal('apigateway.amazonaws.com'),
            action: 'lambda:InvokeFunction',
            sourceArn: `arn:aws:execute-api:${region}:${account}:${wsApi.ref}/*`,
        });

        // Lambda integration for $default route
        const defaultIntegration = new apigatewayv2.CfnIntegration(this, 'WsDefaultIntegration', {
            apiId: wsApi.ref,
            integrationType: 'AWS_PROXY',
            integrationUri: `arn:aws:apigateway:${region}:lambda:path/2015-03-31/functions/${this.lambdaHandlerFn.functionArn}/invocations`,
        });

        // $default route
        new apigatewayv2.CfnRoute(this, 'DefaultRoute', {
            apiId: wsApi.ref,
            routeKey: '$default',
            authorizationType: 'NONE',
            target: `integrations/${defaultIntegration.ref}`,
        });

        // Must have a route to match 'ask' action from client
        new apigatewayv2.CfnRoute(this, 'AskRoute', {
            apiId: wsApi.ref,
            routeKey: 'ask',
            authorizationType: 'NONE',
            target: `integrations/${defaultIntegration.ref}`
        });

        // 5. $connect route with authorizer
        new apigatewayv2.CfnRoute(this, 'ConnectRoute', {
            apiId: wsApi.ref,
            routeKey: '$connect',
            authorizationType: 'CUSTOM',
            authorizerId: wsAuthorizer.ref,
            target: `integrations/${defaultIntegration.ref}`,
        });

        // You need to do this because API Gateway requires an IAM role with the AWSAPIGatewayPushToCloudWatchLogs policy to write access logs to CloudWatch.
        // By setting the CloudWatch Logs role ARN, you authorize API Gateway to send log data to your log group,
        // enabling monitoring and debugging of your WebSocket API. Without this, access logs will not be generated.
        // Create a CloudWatch Log Group
        // Create an IAM role with the AWSAPIGatewayPushToCloudWatchLogs policy.
        // Use its ARN in the command below.
        // aws apigateway update-account
        // Set the CloudWatch Logs role ARN for API Gateway using the AWS CLI:
        //   --patch-operations op=replace,path=/cloudwatchRoleArn,value=arn:aws:iam::<ACCOUNT_ID>:role/<ROLE_NAME>
        const wsLogGroup = new logs.LogGroup(this, 'WsApiLogs', {
            removalPolicy: cdk.RemovalPolicy.DESTROY,
        });

        // Update the stage to enable logging
        const wsStage = new apigatewayv2.CfnStage(this, 'WsApiDevStage', {
            apiId: wsApi.ref,
            stageName: 'dev',
            autoDeploy: true,
            accessLogSettings: {
                destinationArn: wsLogGroup.logGroupArn,
                format: JSON.stringify({
                    requestId: '$context.requestId',
                    routeKey: '$context.routeKey',
                    status: '$context.status',
                    connectionId: '$context.connectionId',
                    error: '$context.error.message',
                    integrationErrorMessage: '$context.integrationErrorMessage'
                }),
            },
            defaultRouteSettings: {
                dataTraceEnabled: true,
                loggingLevel: 'INFO', // or 'ERROR'
            },
        });

        // Grant the Lambdas that talk to the client permission to manage WebSocket connections:
        // the worker streams the reply, the default handler reports it if the worker could not be started,
        // and the failure notifier reports it if the worker failed (a timeout, for example)
        for (const fn of [this.lambdaHandlerFn, this.askWorkerFn, askFailureFn]) {
            fn.role?.addToPrincipalPolicy(new aws_iam.PolicyStatement({
                effect: aws_iam.Effect.ALLOW,
                actions: ['execute-api:ManageConnections'],
                resources: [
                    `arn:aws:execute-api:${region}:${account}:${wsApi.ref}/${wsStage.stageName}/POST/@connections/*`
                ],
            }));
        }
        // Only the worker calls Bedrock
        this.askWorkerFn.role?.addToPrincipalPolicy(new aws_iam.PolicyStatement({
            effect: aws_iam.Effect.ALLOW,
            actions: [
                "bedrock:InvokeModelWithResponseStream",
                "bedrock:InvokeModel"
            ],
            resources: [
                // Inference profile calls
                "arn:aws:bedrock:*:*:inference-profile/*",
                "arn:aws:bedrock:*::inference-profile/*",

                // Foundation model calls (this is what your latest error shows)
                "arn:aws:bedrock:*::foundation-model/*"
            ]
        }));

        // Output the WebSocket endpoint
        this.endpoint = wsApi.attrApiEndpoint + `/${wsStage.stageName}`;
        new cdk.CfnOutput(this, 'WebSocketApiEndpoint', {
            value: this.endpoint,
            description: 'WebSocket API Endpoint',
        });
    }
}