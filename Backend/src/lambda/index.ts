import {startAskWorker} from "./startAskWorker";

//Must use exports.handler for AWS Lambda
exports.handler = async (event: any): Promise<any> => {

    try {
        // Extract routeKey and connectionId from the event
        // connectionId is the unique identifier for the WebSocket connection
        // so we can send messages back to the correct client
        const {routeKey, connectionId} = event.requestContext;

        // Route the request based on routeKey
        // routeKey is the action in payload i.e {"action": "ask", "data": "user prompt here"}
        // make sure routeKey matches the action in client payload
        // and routeKey also defined in API Gateway CDK stack

        // routeKey could be one lambda per route or a single lambda for all routes
        // for simplicity we use single lambda for all routes here
        switch (routeKey) {
            case '$connect':
            case '$disconnect':
                console.log(`${routeKey}: ${connectionId}`);
                return {statusCode: 200, body: 'OK'};
            case 'ask':
                // hand the main logic to the worker Lambda and return straight away
                // API Gateway only waits 29 seconds for this response, the worker streams the reply back
                // to the client over the WebSocket and can run for as long as its own timeout allows
                // maybe could do extra functionality like retrieving from API, knowledge base, perform task with Model context protocol, etc.
                console.log('ask route invoked by connection:', connectionId);
                await startAskWorker(event);
                console.log('ask route handed to worker for connection:', connectionId);
                return {statusCode: 200, body: 'Message sent'};
            default:
                console.log('Invalid route:', routeKey);
                return {statusCode: 400, body: 'Invalid route'};
        }
    } catch (error: any) {
        console.error(`Error processing request: ${error.message}`);
        return {statusCode: 500, body: 'Internal server error, please check logs and try again later.'};
    }
}