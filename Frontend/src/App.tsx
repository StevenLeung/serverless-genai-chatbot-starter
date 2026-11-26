import {useEffect, useRef, useState} from 'react';
import {Box, Button, CircularProgress, Container, Paper, TextField, Typography} from '@mui/material';
import ReactMarkdown from 'react-markdown';
import SendIcon from '@mui/icons-material/Send';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import './App.css';
import {Amplify} from 'aws-amplify';
import {Authenticator} from "@aws-amplify/ui-react";
import '@aws-amplify/ui-react/styles.css';
import DOMPurify from 'dompurify';

import awsExports from './awsExports';
import LogoutIcon from '@mui/icons-material/Logout';
import {fetchAuthSession} from "aws-amplify/auth";

const {Auth, API} = awsExports;
Amplify.configure({Auth});

const App = () => {
    const [messages, setMessages] = useState<{ user: string; bot: string }[]>([]);
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const ws = useRef<WebSocket | null>(null);
    const messagesEndRef = useRef<HTMLDivElement | null>(null);

    // Get the current authenticated user to retrieve the ID token
    const initializeWebSocket = (token: string | undefined) => {
        if (!token) {
            console.log('Token not provided, cannot establish WebSocket connection');
            return;
        }

        console.log('Token found, establishing WebSocket connection');
        if (ws.current !== null) {
            console.log('WebSocket already initialized');
            return;
        }

        ws.current = new WebSocket(`${API}?token=${token}`);
        ws.current.onopen = () => {
            console.log('WebSocket connection opened');
        };
        ws.current.onerror = (error) => {
            console.error('WebSocket error:', error);
        };
        ws.current.onclose = (event) => {
            if (event.wasClean) {
                console.log('WebSocket connection closed');
            } else {
                console.error('WebSocket connection closed unexpectedly');
                setMessages(prev => [
                    ...prev,
                    {user: '', bot: 'Server unexpectedly ended the connection. Please refresh the page and try again.'}
                ]);
            }
        };
        ws.current.onmessage = (event) => {
            if (event.data === '[DONE]') {
                setLoading(false);
            } else {
                setMessages(prev =>
                    prev.length
                        ? [...prev.slice(0, -1), {
                            ...prev[prev.length - 1],
                            bot: (prev[prev.length - 1].bot || '') + event.data
                        }]
                        : prev
                );
            }
        };

    }

    // Establish WebSocket connection
    // Use the idToken for authentication
    // API is the WebSocket URL from aws-exports.js
    // It will never change, but initializeWebSocket() uses it and we include it in the dependency array to satisfy React Hooks rules
    useEffect(() => {
        async function fetchToken() {
            return (await fetchAuthSession()).tokens?.idToken?.toString();
        }

        // get the authentication token from local storage if it exists
        fetchToken().then((t) => {
            if (t) {
                console.log('Token fetched successfully');
                initializeWebSocket(t);
            } else {
                console.log('No token fetched');
            }
        });

        return () => {
            ws.current?.close();
            ws.current = null;
        };
    }, []);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({behavior: 'smooth'});
    }, [messages]);

    // sends a JSON string with an action and data field
    // This matches the API Gateway WebSocket route setup and the Lambda handler logic.
    // this is needed for the Lambda to route the message correctly
    const sendMessage = () => {

        // Check if WebSocket is open before sending message
        // If not, display an error message to the user
        if (!ws.current || ws.current.readyState !== WebSocket.OPEN) {
            console.error('WebSocket is not open. Message not sent.');
            setLoading(false);
            setMessages(prev => [
                ...prev,
                {user: '', bot: 'Unable to send message: connection not established.'}
            ]);
            return;
        }

        // Sanitize user input before sending
        const userMessage = DOMPurify.sanitize(input);
        setInput('');
        setMessages(prev => [...prev, {user: userMessage, bot: ''}]);
        setLoading(true);
        try {
            ws.current.send(JSON.stringify({action: 'ask', data: userMessage}));
        } catch (e: unknown) {
            console.error('WebSocket send error');
            setLoading(false);
        }
    };

    const resetState = () => {
        setInput('');
        setLoading(false);
        setMessages([]);
    }

    const HEADER_HEIGHT = 64; // px, adjust as needed

    return (
        <Authenticator hideSignUp>
            {({signOut}) => (
                <Box sx={{minHeight: '100vh', background: '#f5f5f5', position: 'relative'}}>
                    <Box
                        sx={{
                            position: 'fixed',
                            top: 0,
                            left: 0,
                            width: '100%',
                            height: HEADER_HEIGHT,
                            bgcolor: 'primary.main',
                            color: 'primary.contrastText',
                            display: 'flex',
                            alignItems: 'center',
                            px: 3,
                            boxShadow: 2,
                            zIndex: 1200,
                        }}
                    >
                        <Typography variant="h6" component="div" sx={{flexGrow: 1}}>
                            Fullstack AI Chat Example
                        </Typography>
                        <Button variant={"contained"} onClick={() => {
                            signOut?.();
                            resetState();
                        }} color={"secondary"}
                                startIcon={<LogoutIcon/>}>
                            Logout
                        </Button>
                    </Box>
                    <Container maxWidth="sm" sx={{pb: 10, pt: `${HEADER_HEIGHT + 16}px`}}>
                        <Paper elevation={3} sx={{
                            p: 3, minHeight: '70vh', maxHeight: '70vh', overflowY: 'auto'
                        }}>
                            <div>
                                {messages.map((m, i) => (
                                    <Box
                                        key={i}
                                        display="flex"
                                        flexDirection="column"
                                        alignItems={m.user ? "flex-end" : "flex-start"}
                                        mb={2}
                                    >
                                        {/* User message */}
                                        {m.user && (
                                            <Paper
                                                elevation={2}
                                                sx={{
                                                    p: 1.5,
                                                    bgcolor: "#1976d2",
                                                    color: "#fff",
                                                    maxWidth: "75%",
                                                    borderRadius: "16px 16px 4px 16px",
                                                    alignSelf: "flex-end",
                                                }}
                                            >
                                                <Typography variant="body2">{m.user}</Typography>
                                            </Paper>
                                        )}
                                        {/* Bot message */}
                                        {m.bot && (
                                            <Paper
                                                elevation={1}
                                                sx={{
                                                    p: 1.5,
                                                    bgcolor: "#f1f1f1",
                                                    color: "#222",
                                                    maxWidth: "75%",
                                                    borderRadius: "16px 16px 16px 4px",
                                                    alignSelf: "flex-start",
                                                    mt: m.user ? 1 : 0,
                                                }}
                                            >
                                                <ReactMarkdown>{m.bot}</ReactMarkdown>
                                            </Paper>
                                        )}
                                    </Box>
                                ))}
                                <div ref={messagesEndRef}/>
                            </div>
                        </Paper>
                    </Container>
                    <Box
                        sx={{
                            position: 'fixed',
                            bottom: 0,
                            left: 0,
                            width: '100%',
                            background: '#fff',
                            borderTop: '1px solid #e0e0e0',
                            py: 2,
                            zIndex: 10,
                        }}
                    >
                        <Container maxWidth="sm">
                            <Box sx={{display: 'flex', gap: 1}}>
                                <TextField
                                    fullWidth
                                    value={input}
                                    onChange={e => setInput(e.target.value)}
                                    onKeyDown={e => {
                                        if (e.key === 'Enter' && !loading && input.trim()) {
                                            e.preventDefault();
                                            sendMessage();
                                        }
                                    }}
                                    variant="outlined"
                                    size="small"
                                    placeholder="Type your question..."
                                />
                                <Button
                                    variant="contained"
                                    color="primary"
                                    onClick={sendMessage}
                                    sx={{minWidth: 100}}
                                    disabled={!input || loading}>
                                    {loading ? <CircularProgress size={18} color="inherit"/> : <SendIcon/>}
                                </Button>
                                <Button
                                    variant="outlined"
                                    color="secondary"
                                    onClick={() => setMessages([])}
                                    disabled={loading || messages.length === 0}
                                    sx={{minWidth: 100}}
                                >
                                    <RestartAltIcon/>
                                </Button>
                            </Box>
                        </Container>
                    </Box>
                </Box>
            )}
        </Authenticator>
    );
};

export default App;

