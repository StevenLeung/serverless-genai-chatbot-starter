import WebSocket from 'ws';

// A mock WebSocket server if you want to test streaming a large markdown response in chunks to frontend
// over WebSocket without setting up a real backend with LLM.
const WSS = (server: any) => {
    const wss = new WebSocket.Server({server});

    wss.on('connection', ws => {
        ws.on('message', message => {
            // Simulate streaming a large markdown response in chunks
            const markdownChunks = [
                '# Large Markdown Response\n\n',
                '## Section 1\n\n',
                '- Item 1\n- Item 2\n- Item 3\n\n',
                '## Section 2\n\n',
                'Some paragraph text here.\n\n',
                '```js\nconsole.log("Hello, world!");\n```\n\n',
                '## Section 3\n\n',
                Array(30).fill('More content here...\n\n').join(''),
                '[DONE]'
            ];

            let i = 0;
            const interval = setInterval(() => {
                if (i < markdownChunks.length) {
                    ws.send(markdownChunks[i]);
                    i++;
                } else {
                    clearInterval(interval);
                }
            }, 750); // 750ms between chunks
        });
    });
    return wss;
}

export default WSS;