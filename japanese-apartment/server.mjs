import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const threeRoot = path.join(root, '..', 'node_modules', 'three');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };
const port = Number(process.env.PORT || 4188);

http.createServer(async (req, res) => {
  try {
    const url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const vendor = url.startsWith('/vendor/');
    const base = vendor ? threeRoot : root;
    const rel = vendor ? url.slice(7) : (url === '/' ? '/index.html' : url);
    const file = path.resolve(base, '.' + rel);
    if (!file.startsWith(base + path.sep) || !(await stat(file)).isFile()) throw new Error();
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Content-Length': body.length });
    res.end(body);
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log('Japanese apartment: http://127.0.0.1:' + port + '/'));
