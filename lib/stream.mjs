// The game's picture for the panel: a local HTTP server that sends a project's frames as MJPEG
// (multipart/x-mixed-replace), which an <img> shows as it comes. Frames only flow while someone watches (the session
// asks the bridge for them). The address carries a random key, so no other page or program reads the game.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { existingSession } from './session.mjs';

const HOST = '127.0.0.1';
const BOUNDARY = 'godotframe';

function writeFrame(res, jpeg) {
  res.write(`--${BOUNDARY}\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`);
  res.write(jpeg);
  res.write('\r\n');
}

// One viewer per game: a new connection ends the one before (an <img> whose address changed, or a panel that loaded
// again, doesn't always let go of a multipart stream). A viewer that doesn't keep up skips frames instead of piling them.
const viewers = new Map(); // session → res

function admit(session, res) {
  viewers.get(session)?.end();
  viewers.set(session, res);
  return () => { if (viewers.get(session) === res) viewers.delete(session); };
}

function serve(req, res, key) {
  const url = new URL(req.url, `http://${HOST}`);
  const session = url.pathname === `/${key}/stream` ? existingSession(url.searchParams.get('root') || '') : null;
  if (!session) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Niet gevonden.');
    return;
  }
  res.writeHead(200, {
    'Content-Type': `multipart/x-mixed-replace; boundary=${BOUNDARY}`,
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
  });
  res.flushHeaders(); // at once, also before the first frame (no game yet): the viewer is connected
  const forget = admit(session, res);
  let waiting = false; // the viewer hasn't taken the last frame yet: skip until it has
  const send = (jpeg) => {
    if (waiting || res.writableEnded) return;
    writeFrame(res, jpeg);
    if (res.writableNeedDrain) {
      waiting = true;
      res.once('drain', () => { waiting = false; });
    }
  };
  if (session.frame) send(session.frame.jpeg);
  const onFrame = (frame) => send(frame.jpeg);
  session.on('frame', onFrame);
  session.watch(1);
  res.on('close', () => {
    forget();
    session.off('frame', onFrame);
    session.watch(-1);
  });
}

/** Starts the server once: { url(root), close() }; url gives a project's stream address. */
export async function startStreamServer() {
  const key = randomBytes(16).toString('hex');
  const server = createServer((req, res) => serve(req, res, key));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, HOST, resolve);
  });
  const base = `http://${HOST}:${server.address().port}/${key}`;
  return {
    url: (root) => `${base}/stream?root=${encodeURIComponent(root)}`,
    /** Whether a session has a viewer now (for the tests). */
    watched: (session) => viewers.has(session),
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); }),
  };
}
