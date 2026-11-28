import {askHandler} from "../lambda/askHandler";

// Worker Lambda: started asynchronously by the WebSocket handler (see lambda/startAskWorker.ts).
// It is not behind API Gateway, so the 29 second limit does not apply here, only this function's own timeout (see CDK).
// Streams the Bedrock response back to the client over the WebSocket connection.
//Must use exports.handler for AWS Lambda
exports.handler = async (event: any): Promise<void> => {
    await askHandler(event);
}
