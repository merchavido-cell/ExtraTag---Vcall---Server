const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');

const app = express();

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "*"
};

app.use(cors(corsHeaders));

app.get('/', (req, res) => {
    res.send("VCall Server is Running");
});

const server = http.createServer(app);
const wss = new WebSocket.Server({ noServer: true });

const rooms = new Map();

wss.on('connection', (ws, req) => {
    const urlParts = req.url.split('/');
    const roomId = urlParts[urlParts.length - 1];

    if (!roomId) {
        ws.close(4000, "Missing room ID");
        return;
    }

    const userId = "user_" + Math.random().toString(36).substring(2, 9);
    
    if (!rooms.has(roomId)) {
        rooms.set(roomId, []);
    }
    const clients = rooms.get(roomId);
    
    const newClient = { socket: ws, id: userId };
    clients.push(newClient);

    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);
            data.from = userId;

            if (data.to) {
                const targetClient = clients.find(c => c.id === data.to);
                if (targetClient && targetClient.socket.readyState === WebSocket.OPEN) {
                    targetClient.socket.send(JSON.stringify(data));
                }
            } else {
                clients.forEach(c => {
                    if (c.socket !== ws && c.socket.readyState === WebSocket.OPEN) {
                        c.socket.send(JSON.stringify(data));
                    }
                });
            }
        } catch (err) {
            console.error("שגיאה בפענוח הודעת ה-Signaling:", err);
        }
    });

    ws.on('close', () => {
        const currentClients = rooms.get(roomId);
        if (!currentClients) return;

        const updatedClients = currentClients.filter((c) => c.socket !== ws);
        
        if (updatedClients.length === 0) {
            rooms.delete(roomId);
        } else {
            rooms.set(roomId, updatedClients);
            updatedClients.forEach(c => {
                if (c.socket.readyState === WebSocket.OPEN) {
                    c.socket.send(JSON.stringify({ type: "user-left", userId: userId }));
                }
            });
        }
    });

    setTimeout(() => {
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "welcome", userId: userId }));
            clients.forEach(c => {
                if (c.socket !== ws && c.socket.readyState === WebSocket.OPEN) {
                    c.socket.send(JSON.stringify({ type: "user-joined", userId: userId }));
                }
            });
        }
    }, 100);
});

app.post('/room/:roomId', (req, res) => {
    res.json({ ok: true, status: "ROOM_CREATED" });
});

app.get('/room/:roomId', (req, res) => {
    const roomId = req.params.roomId;
    const clients = rooms.get(roomId) || [];
    res.json({ 
        ok: true, 
        status: "ROOM_READY",
        count: clients.length 
    });
});

server.on('upgrade', (request, socket, head) => {
    if (request.url.startsWith('/room/')) {
        wss.handleUpgrade(request, socket, head, (ws) => {
            wss.emit('connection', ws, request);
        });
    } else {
        socket.destroy();
    }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
