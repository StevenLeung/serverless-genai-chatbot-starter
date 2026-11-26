import jwt from 'jsonwebtoken';
import jwksClient from 'jwks-rsa';

const {ISSUER} = process.env;

const client = jwksClient({
    jwksUri: `${ISSUER}/.well-known/jwks.json`
});

function getKey(header: any, callback: any) {
    client.getSigningKey(header.kid, function (err, key) {
        if (err) {
            callback(err, null);
            return;
        }
        if (!key) {
            callback(new Error('Signing key not found'), null);
            return;
        }
        const signingKey = key.getPublicKey();
        callback(null, signingKey);
    });
}

const generatePolicy = (principalId: string, effect: string, resource: string, context: any = {}) => {
    return {
        principalId,
        policyDocument: {
            Version: '2012-10-17',
            Statement: [
                {
                    Action: 'execute-api:Invoke',
                    Effect: effect,
                    Resource: resource
                }
            ]
        },
        context
    };
}

const extractToken = (event: any): string | null => {
    // Check query string parameters
    if (event.queryStringParameters) {
        if (event.queryStringParameters.token) {
            console.log('Found token in query string');
            return event.queryStringParameters.token;
        }

        console.log('No token in query string parameters');
    }

    // Check headers
    if (event.headers) {
        const authHeader = event.headers['authorization'] || event.headers['Authorization'];
        if (authHeader) {
            console.log('Found token in headers');
            if (authHeader.startsWith('Bearer ')) {
                console.log('stripping Bearer prefix from header');
                return authHeader.slice(7);
            }

            return authHeader;
        }
    }

    console.log('No token found in event');
    return null;
}
// Authorizer handler
// Validates JWT token from query string or headers
exports.handler = async (event: any) => {

    const failedResponse = generatePolicy('user', 'Deny', event.methodArn);

    if (!event) {
        console.error('No event received');
        return failedResponse;
    }

    if (!ISSUER) {
        console.error('Lambda environment variable(s) missing');
        return failedResponse;
    }

    console.log('Authorizer invoked');
    const token = extractToken(event);
    if (!token) {
        console.log('No token');
        return failedResponse;
    }

    try {
        await new Promise((resolve, reject) => {
            jwt.verify(token, getKey, {
                algorithms: ['RS256'],
                issuer: `${ISSUER}`
            }, (err, decoded) => {
                if (err) {
                    reject(err);
                } else {
                    resolve(decoded);
                }
            });
        });
    } catch (e) {
        console.error('Token verification failed', e);
        return failedResponse;
    }

    console.log('Token is valid');
    return generatePolicy('user', 'Allow', event.methodArn);
};