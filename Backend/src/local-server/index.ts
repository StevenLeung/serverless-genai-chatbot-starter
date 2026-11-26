import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import BedrockWebSocket from "./Bedrock-WebSocket";
import dotenv from 'dotenv';
import helmet from 'helmet';

dotenv.config();
const PORT = 4000;

const app = express();
app.use(helmet());
app.use(cors());
app.use(express.json());

const server = createServer(app);

server.on("error", (err) => {
    console.error("Error starting server:", err);
});

console.log(`Starting server on port ${PORT}`);
server.listen(PORT, async () => {
    console.log(`Server running on http://localhost:${PORT}`);
    try {
        await BedrockWebSocket(server)
    }
    catch (err) {
        console.error("Error initializing WebSocket:", err);
    }
});

