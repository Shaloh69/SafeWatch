// S-1: the API refuses a Socket.IO handshake without the user's JWT, and only sends each event to the people allowed
// to see it. TWIN FILE: identical in both apps. `auth` is a callback so a reconnect sends the CURRENT cookie.
import Cookies from 'js-cookie';
import { io } from 'socket.io-client';

export function connectSocket() {
  return io(process.env.NEXT_PUBLIC_API_URL, {
    transports: ['websocket'],
    auth: (cb) => cb({ token: Cookies.get('token') ?? '' }),
  });
}
