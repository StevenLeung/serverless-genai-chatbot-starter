import {InvokeCommand, LambdaClient} from "@aws-sdk/client-lambda";
import {WebSocketClient} from "./WebSocketClient";

const {AWS_REGION, WORKER_FUNCTION_NAME} = process.env;
const lambdaClient = new LambdaClient({region: AWS_REGION});

// Hands the slow work (streaming from Bedrock) to the worker Lambda and returns straight away.
// InvocationType 'Event' is asynchronous: Lambda queues the invocation and answers 202 immediately,
// so API Gateway's 29 second integration timeout only covers this quick call, not the whole reply.
// The reply still reaches the browser over the open WebSocket connection, posted by the worker.
export const startAskWorker = async (event: any): Promise<void> => {
    const {domainName, stage, connectionId} = event.requestContext;

    try {
        if (!WORKER_FUNCTION_NAME) {
            throw new Error('WORKER_FUNCTION_NAME is not set in environment variables.');
        }

        // Pass only what the worker needs: where to reply, and the prompt
        const payload = {requestContext: {domainName, stage, connectionId}, body: event.body};
        const response = await lambdaClient.send(new InvokeCommand({
            FunctionName: WORKER_FUNCTION_NAME,
            InvocationType: 'Event',
            Payload: Buffer.from(JSON.stringify(payload)),
        }));

        if (response.StatusCode !== 202) {
            throw new Error(`Unexpected status code from async invoke: ${response.StatusCode}`);
        }
    } catch (err) {
        // The worker never started, so tell the client here or the UI would wait forever for [DONE]
        console.error('Error starting ask worker:', err);
        const apiGw = new WebSocketClient(domainName, stage);
        await apiGw.postToConnectionAsync(connectionId, `**Error:** Unable to start your request. Please check logs and try again later.`);
        await apiGw.postToConnectionAsync(connectionId, '[DONE]');
    }
}
