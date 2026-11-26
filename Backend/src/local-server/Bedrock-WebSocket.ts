import WebSocket from 'ws';
import {BedrockRuntimeClient, InvokeModelWithResponseStreamCommand} from '@aws-sdk/client-bedrock-runtime';
import validator from 'validator';
import {createModelInput, validateMaxTokens} from "../lambda/askHandler";

// Note: defaults to 'ap-southeast-2' if AWS_REGION is not set
// Adjust as necessary for your deployment region
const MY_REGION = process.env.AWS_REGION ?? 'ap-southeast-2';
const bedrock = new BedrockRuntimeClient({region: MY_REGION}); // Set your region

// Code quality here is more for tutorial purposes, not production use.
// Lambda folder contains more productionized code patterns.
const BedrockWebSocket = async (server: any) => {
    console.log('BedrockWebSocket initialized');

    // The max_tokens value is hardcoded to 1024, which might be low for a conversational AI assistant.
    // This could result in truncated responses for longer answers.
    // Consider making this configurable via environment variables or increasing the default value to allow for more comprehensive responses.
    const {MODEL_ID, MAX_TOKENS} = process.env;

    // This local implementation only works as long since the same local server instance handles all messages for a connection.
    // Same can not be said for production, use a persistent store like dynamo for conversation history.
    const userHistories = new Map();
    const wss = new WebSocket.Server({server});
    wss.on("connection", (ws) => {
        console.log("Client successfully connected");
        userHistories.set(ws, []);

        ws.on("message", async (message) => {

            if (!MODEL_ID) {
                ws.send('**Error:** MODEL_ID is not set in environment variables.');
                ws.send('[DONE]');
                return;
            }

            const history = userHistories.get(ws) || [];
            // Expect the client to send a prompt string
            const {data: prompt} = JSON.parse(message.toString());
            // Sanitize user input
            const sanitizedPrompt = validator.escape(validator.trim(prompt));
            history.push({role: 'user', content: sanitizedPrompt});

            /// This input structure may change depending on the Bedrock model used
            const maxTokens = validateMaxTokens(MAX_TOKENS);
            const input = createModelInput(MODEL_ID, history, maxTokens);

            try {
                const command = new InvokeModelWithResponseStreamCommand(input);
                const response = await bedrock.send(command);
                if (response && response.body) {
                    // Stream chunks to the WebSocket client
                    const chunks: string[] = [];
                    for await (const event of response.body) {
                        if (event.chunk?.bytes) {
                            const data = new TextDecoder().decode(event.chunk.bytes);
                            try {
                                const parsed = JSON.parse(data);
                                if (parsed.delta?.text) {
                                    ws.send(parsed.delta.text);
                                    chunks.push(parsed.delta.text);
                                }
                            } catch (e) {
                                // Non-JSON keep-alive or heartbeat chunks from the Bedrock stream are expected and safely ignored.
                                // Log them at debug level to aid troubleshooting in potential future issues.
                                console.debug('Ignored non-JSON Bedrock stream chunk', {data, error: e});
                            }
                        }
                    }
                    const fullResponse = chunks.join('');
                    history.push({role: 'assistant', content: fullResponse});
                }
                ws.send("[DONE]");
                userHistories.set(ws, history);
            } catch (err: any) {
                console.error(err);
                // Send detailed error message to client is okay in local/dev environments
                // Be cautious about leaking internal details in production
                ws.send(`**Error:** Unable to get response from Bedrock. ${err.message}.`);
                ws.send('[DONE]');
            }
        });

        ws.on("close", () => {
            console.log("Client disconnected");
            userHistories.delete(ws);
        });
    });

    return wss;
}

export default BedrockWebSocket;