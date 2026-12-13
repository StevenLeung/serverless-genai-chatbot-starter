import {WebSocketClient} from "../lambda/WebSocketClient";

// On-failure destination for the worker Lambda (see CDK).
// Lambda calls this when the worker fails every attempt, including when it hits its timeout,
// which the worker cannot report itself because it has been stopped.
// The event is an invocation record: requestPayload is what the worker was given,
// responsePayload has the error, requestContext.condition says why it was sent here.
// Tell the client so the UI does not wait forever for [DONE].
//Must use exports.handler for AWS Lambda
exports.handler = async (record: any): Promise<void> => {
    const {domainName, stage, connectionId} = record?.requestPayload?.requestContext ?? {};

    // Log why it failed, but not the payload: it contains the user's prompt
    console.error('Ask worker failed', {
        condition: record?.requestContext?.condition,
        error: record?.responsePayload?.errorMessage,
        connectionId,
    });

    if (!domainName || !stage || !connectionId) {
        console.error('No connection details in the failure record, cannot notify the client.');
        return;
    }

    try {
        const apiGw = new WebSocketClient(domainName, stage);
        await apiGw.postToConnectionAsync(connectionId, `**Error:** The response took too long or failed. Please try again.`);
        await apiGw.postToConnectionAsync(connectionId, '[DONE]');
    } catch (err) {
        // The client has probably gone (410 Gone), nothing more to do. Do not throw, that would only trigger retries.
        console.error('Could not notify the client of the failure:', err);
    }
}
