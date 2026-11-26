import {ApiGatewayManagementApiClient, PostToConnectionCommand} from "@aws-sdk/client-apigatewaymanagementapi";

export class WebSocketClient {
    private readonly client: ApiGatewayManagementApiClient;

    constructor(domainName: string, stage: string) {
        this.client = new ApiGatewayManagementApiClient({
            endpoint: `https://${domainName}/${stage}`,
        });
    }

    public async postToConnectionAsync(connectionId: string | undefined, message: string): Promise<void> {
        if (connectionId === undefined) {
            throw new Error("The Connection ID was not supplied.");
        }

        const command = new PostToConnectionCommand({
            ConnectionId: connectionId,
            Data: Buffer.from(message),
        });

        await this.client.send(command);
    }
}
