import {DynamoDBClient, GetItemCommand, PutItemCommand} from "@aws-sdk/client-dynamodb";

// The Lambda execution environment should always have AWS_REGION set
// Please adjust the default region as necessary for your deployment region
const {AWS_REGION, CONVERSATION_HISTORY_TABLE: TABLE_NAME} = process.env;
const dynamoDbClient = new DynamoDBClient({region: AWS_REGION }); // Initialize DynamoDB client

// Helper to get history
export async function getMessageHistory(connectionId: string) {
    console.log(`Getting message history for connection: ${connectionId}`);
    try {
        const result = await dynamoDbClient.send(new GetItemCommand({
            TableName: TABLE_NAME!,
            Key: {connectionId: {S: connectionId}},
            ConsistentRead: true, // IMPORTANT: Ensure we read the latest data
        }));
        if (result.Item && result.Item.messages) {
            return result.Item.messages.L!.map(m => JSON.parse(m.S!));
        }
    } catch (error) {
        console.error('Error getting message history:', error);
        throw error;
    }
    return [];
}

// Returns a Unix timestamp (in seconds) for 7 days from now, suitable for DynamoDB TTL
const getSevenDaysFromNowUnixSeconds = () => {
    return Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60;
}

// Helper to save history
export async function saveMessageHistory(connectionId: string, history: Array<{ role: string, content: string }>) {
    console.log('Saving message history for connection:', connectionId);
    try {
        await dynamoDbClient.send(new PutItemCommand({
            TableName: TABLE_NAME!,
            Item: {
                connectionId: {S: connectionId},
                messages: {L: history.map(m => ({S: JSON.stringify(m)}))},
                ttl: {N: getSevenDaysFromNowUnixSeconds().toString()}, // TTL attribute
            }
        }));
    } catch (error) {
        console.error('Error saving message history:', error);
        throw error;
    }
}