import * as cdk from 'aws-cdk-lib/core';
import {Construct} from 'constructs';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import {Mfa} from 'aws-cdk-lib/aws-cognito';
import {WebsocketApiConstruct} from './websocket-api-construct';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';

export class CdkStack extends cdk.Stack {
    constructor(scope: Construct, id: string, props?: cdk.StackProps) {
        super(scope, id, props);

        // The code that defines our stack goes here

        // Global removalPolicy is set to DESTROY. While this is fine for development, using this setting in production would result in data loss for resources that use it.
        // Consider using environment-specific configuration (e.g. DEV, STAGING, PROD) to set different removal policies based on the environment.
        const GLOBAL_REMOVAL_POLICY = cdk.RemovalPolicy.DESTROY; // For dev only; use RETAIN for production

        // Bedrock does not have a dedicated CDK construct yet: model access must still be requested/enabled via the AWS Console,
        // but this stack configures the IAM permissions required to invoke Bedrock from our resources.

        ///////////
        // AUTHENTICATION
        ///////////

        const userPool = new cognito.UserPool(this, 'MyUserPool', {
            selfSignUpEnabled: false,
            signInAliases: {email: true},
            mfa: Mfa.REQUIRED,
            mfaSecondFactor: {
                otp: true,
                sms: false,
            },
            passwordPolicy: {
                minLength: 12,
                requireLowercase: true,
                requireUppercase: true,
                requireDigits: true,
                requireSymbols: true,
                tempPasswordValidity: cdk.Duration.days(1),
            },
            accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
            removalPolicy: GLOBAL_REMOVAL_POLICY,
        });

        const userPoolClient = new cognito.UserPoolClient(this, 'MyUserPoolClient', {
            userPool,
            generateSecret: false,
        });

        ///////////
        // FRONTEND
        ///////////

        // Note: It's recommended to set up CloudFront in front of the S3 bucket for better performance and security.
        const websiteBucket = new s3.Bucket(this, 'WebsiteBucket', {
            websiteIndexDocument: 'index.html',
            publicReadAccess: false,
            removalPolicy: GLOBAL_REMOVAL_POLICY,
            autoDeleteObjects: true,
        });

        new cdk.CfnOutput(this, 'WebsiteBucketName', {
            value: websiteBucket.bucketName,
            description: 'S3 bucket name for website hosting',
            exportName: 'WebsiteBucketName',
        });

        // CloudFront distribution for the S3 bucket
        // Using Origin Access Control (OAC) for secure access
        const distribution = new cloudfront.Distribution(this, 'WebsiteDistribution', {
            defaultBehavior: {
                origin: origins.S3BucketOrigin.withOriginAccessControl(websiteBucket, {originAccessLevels: [cloudfront.AccessLevel.READ]}),
                viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
            },
            defaultRootObject: 'index.html',
        });

        // Output the CloudFront URL
        new cdk.CfnOutput(this, 'CloudFrontURL', {
            value: distribution.distributionDomainName,
            description: 'CloudFront distribution URL for website',
        });

        new cdk.CfnOutput(this, 'DistributionId', {
            value: distribution.distributionId,
            description: 'CloudFront distribution ID',
            exportName: 'WebsiteDistributionId',
        });

        ///////////
        // BACKEND
        ///////////
        const conversationHistoryTable = new dynamodb.Table(this, 'MyConversationHistoryTable', {
            partitionKey: {name: 'connectionId', type: dynamodb.AttributeType.STRING},
            billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
            removalPolicy: GLOBAL_REMOVAL_POLICY, // For dev only; use RETAIN for production
            timeToLiveAttribute: 'ttl', // Enable TTL to automatically delete old items
        });

        // All things related to WebSocket API encapsulated into its own Construct to keep things clean
        const wsApi = new WebsocketApiConstruct(this, 'MyWebSocketApi', {userPoolProviderUrl: userPool.userPoolProviderUrl});
        // The worker Lambda reads and writes the conversation history, the default handler no longer touches it
        wsApi.askWorkerFn.addEnvironment('CONVERSATION_HISTORY_TABLE', conversationHistoryTable.tableName);
        // Grant the worker Lambda read/write permissions to the DynamoDB table
        conversationHistoryTable.grantReadWriteData(wsApi.askWorkerFn);

        ////////////
        // EXPORTS
        ////////////

        new cdk.CfnOutput(this, 'ConversationHistoryTableName', {
            value: conversationHistoryTable.tableName,
            description: 'DynamoDB table for conversation history',
        });

        // Store important values in SSM Parameter Store for frontend access
        const ssmParam = new ssm.StringParameter(this, 'MyFrontEndExports', {
            parameterName: `/${this.stackName}/frontend/config`,
            stringValue: JSON.stringify({
                Auth: {
                    Cognito: {
                        userPoolId: userPool.userPoolId,
                        userPoolClientId: userPoolClient.userPoolClientId,
                    }
                },
                API: wsApi.endpoint
            }),
            description: 'SSM parameter for frontend Cognito and API Gateway config',
        });

        new cdk.CfnOutput(this, 'MyFrontEndExportsParamName', {
            value: ssmParam.parameterName,
            description: 'SSM parameter name for frontend Cognito config',
            exportName: 'FrontEndConfigParamName',
        });

    }
}
