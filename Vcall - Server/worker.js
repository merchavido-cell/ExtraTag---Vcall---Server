const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');

const app = express();

// כותרות ה-CORS שיאפשרו לאפליקציה המקומית שלך לדבר עם השרת
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "*"
};

app.use(cors(corsHeaders));

// נתיב ברירת מחדל (אם הגיעו לכתובת הראשית למשל)
app.get('/', (req, res) => {
    res.send("VCall Server is Running");
});

const server = http.createServer(app);
const wss = new WebSocket.Server({ noServer: true });

// ניהול החדרים בזיכרון השרת (במקום Durable Objects)
const rooms = new Map();

wss.on('connection', (ws, req) => {
    const urlParts = req.url.split('/');
    const roomId = urlParts[2]; // מחלץ את ה-roomId מתוך /room/:roomId

    if (!roomId) {
        ws.close(4000, "Missing room ID");
        return;
    }

    // יצירת מזהה ייחודי זמני למשתתף בחדר
    const userId = "user_" + Math.random().toString(36).substring(2, 9);
    
    if (!rooms.has(roomId)) {
        rooms.set(roomId, []);
    }
    const clients = rooms.get(roomId);
    
    // שמירת הלקוח החדש עם ה-ID שלו
    const newClient = { socket: ws, id: userId };
    clients.push(newClient);

    // האזנה להודעות Signaling
    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);
            
            // אנחנו מוסיפים להודעה מי שלח אותה
            data.from = userId;

            // אם ההודעה מיועדת למשתמש ספציפי (הודעת WebRTC ישירה)
            if (data.to) {
                const targetClient = clients.find(c => c.id === data.to);
                if (targetClient && targetClient.socket.readyState === WebSocket.OPEN) {
                    targetClient.socket.send(JSON.stringify(data));
                }
            } else {
                // שידור הודעה כללית לכולם (למשל הודעות צ'אט, או כשמשתמש חדש מציג את עצמו)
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

    // טיפול בהתנתקות משתמש (סגירת חלון / איבוד קליטה)
    ws.on('close', () => {
        const currentClients = rooms.get(roomId);
        if (!currentClients) return;

        // הסרה מרשימת הלקוחות הפעילים
        const updatedClients = currentClients.filter((c) => c.socket !== ws);
        
        if (updatedClients.length === 0) {
            rooms.delete(roomId);
        } else {
            rooms.set(roomId, updatedClients);
            // שליחת הודעה לשאר המשתתפים: "משתמש X עזב"
            updatedClients.forEach(c => {
                if (c.socket.readyState === WebSocket.OPEN) {
                    c.socket.send(JSON.stringify({ type: "user-left", userId: userId }));
                }
            });
        }
    });

    // מיד לאחר החיבור, נשלח למשתמש החדש את ה-ID שלו, ונבשר לשאר
    setTimeout(() => {
        if (ws.readyState === WebSocket.OPEN) {
            // 1. שלח למשתמש עצמו את המזהה שלו
            ws.send(JSON.stringify({ type: "welcome", userId: userId }));

            // 2. ספר לכל השאר בחדר שהצטרף משתמש חדש
            clients.forEach(c => {
                if (c.socket !== ws && c.socket.readyState === WebSocket.OPEN) {
                    c.socket.send(JSON.stringify({ type: "user-joined", userId: userId }));
                }
            });
        }
    }, 100);
});

// תמיכה בבקשות HTTP רגילות לחדר (למשל פוסט ליצירה או גט לקבלת כמות אנשים)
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

// ניתוב ושדרוג בקשות ה-WebSocket מהדפדפן
server.on('upgrade', (request, socket, head) => {
    if (request.url.startsWith('/room/')) {
        wss.handleUpgrade(request, socket, head, (ws) => {
            wss.emit('connection', ws, request);
        });
    } else {
        socket.destroy();
    }
});

// הפעלה על הפורט ש-Render מקצה
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
