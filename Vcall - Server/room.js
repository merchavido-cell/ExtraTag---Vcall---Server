export class Room {
  constructor(state, env) {
    this.state = state;
    // נשמור את הלקוחות כאובייקטים שמכילים את ה-Socket ואת ה-ID הייחודי שלהם
    this.clients = []; 
  }

  async fetch(request) {
    const url = new URL(request.url);
    const method = request.method;

    // ===== יצירת חדר (HTTP רגיל) =====
    if (method === "POST") {
      return new Response(JSON.stringify({ ok: true, status: "ROOM_CREATED" }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }

    if (method === "OPTIONS") {
      return new Response("OK", { status: 200 });
    }

    // ===== טיפול ב-GET: חיבורי WebSocket ונתוני חדר =====
    if (method === "GET") {
      const upgradeHeader = request.headers.get("Upgrade") || "";
      
      if (upgradeHeader.toLowerCase() === "websocket") {
        const webSocketPair = new WebSocketPair();
        const [client, server] = Object.values(webSocketPair);

        server.accept();

        // יצירת מזהה ייחודי זמני למשתתף בחדר
        const userId = "user_" + Math.random().toString(36).substring(2, 9);
        
        // שמירת הלקוח החדש עם ה-ID שלו
        const newClient = { socket: server, id: userId };
        this.clients.push(newClient);

        // האזנה להודעות Signaling
        server.addEventListener("message", (event) => {
          try {
            const data = JSON.parse(event.data);
            
            // אנחנו מוסיפים להודעה מי שלח אותה (הדפדפנים האחרים חייבים לדעת זאת!)
            data.from = userId;

            // אם ההודעה מיועדת למשתמש ספציפי (הודעת WebRTC ישירה)
            if (data.to) {
              const targetClient = this.clients.find(c => c.id === data.to);
              if (targetClient && targetClient.socket.readyState === 1) { // 1 = OPEN
                targetClient.socket.send(JSON.stringify(data));
              }
            } else {
              // שידור הודעה כללית לכולם (למשל הודעות צ'אט, או כשמשתמש חדש מציג את עצמו)
              for (const c of this.clients) {
                if (c.socket !== server && c.socket.readyState === 1) {
                  c.socket.send(JSON.stringify(data));
                }
              }
            }
          } catch (err) {
            console.error("שגיאה בפענוח הודעת ה-Signaling:", err);
          }
        });

        // טיפול בהתנתקות משתמש (סגירת חלון / איבוד קליטה)
        server.addEventListener("close", () => {
          // הסרה מרשימת הלקוחות הפעילים
          this.clients = this.clients.filter((c) => c.socket !== server);

          // שליחת הודעה דרמטית לשאר ה-49 משתתפים: "משתמש X עזב, תמחקו את תג הוידאו שלו"
          for (const c of this.clients) {
            if (c.socket.readyState === 1) {
              c.socket.send(JSON.stringify({ type: "user-left", userId: userId }));
            }
          }
        });

        // מיד לאחר החיבור, נשלח למשתמש החדש את ה-ID שלו,
        // ונשלח לשאר המשתתפים הודעה שהוא הצטרף כדי שהם יתחילו איתו שיחת WebRTC
        setTimeout(() => {
          // 1. שלח למשתמש עצמו את המזהה שלו
          server.send(JSON.stringify({ type: "welcome", userId: userId }));

          // 2. ספר לכל השאר בחדר שהצטרף משתמש חדש
          for (const c of this.clients) {
            if (c.socket !== server && c.socket.readyState === 1) {
              c.socket.send(JSON.stringify({ type: "user-joined", userId: userId }));
            }
          }
        }, 100);

        return new Response(null, {
          status: 101,
          webSocket: client
        });
      }

      // החזרת מספר המשתתפים הנוכחי בחדר (עד מקסימום 50)
      return new Response(JSON.stringify({ 
        ok: true, 
        status: "ROOM_READY",
        count: this.clients.length 
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }

    return new Response("Method Not Allowed", { status: 405 });
  }
}