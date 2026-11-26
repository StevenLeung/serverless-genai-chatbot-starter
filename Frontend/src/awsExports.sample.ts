// aws-exports.ts
const awsExports = {
    Auth: {
        Cognito: {
            userPoolId: 'us-east-1_XXXXXXXXX',
            userPoolClientId: 'xxxxxxxxxxxxxxxxxxxxxxxxxx',
        }
    },
    API: 'ws://localhost:4000'
};

export default awsExports;