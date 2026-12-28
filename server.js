import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/src/style.css', ['src/style.css', 'text/css']],
  ['/src/app.js', ['src/app.js', 'text/javascript']],
  ['/src/notation.js', ['src/notation.js', 'text/javascript']],
  ['/src/course.js', ['src/course.js', 'text/javascript']],
  ['/src/repertoire.js', ['src/repertoire.js', 'text/javascript']],
  ['/src/engine.js', ['src/engine.js', 'text/javascript']],
]);
const port = Number(process.env.PORT ?? 4173);

createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  const file = files.get(path);
  if (!file) {
    response.writeHead(404).end();
    return;
  }
  try {
    const contents = await readFile(new URL(file[0], import.meta.url));
    response.writeHead(200, { 'Content-Type': `${file[1]}; charset=utf-8`, 'Cache-Control': 'no-cache' });
    response.end(contents);
  } catch (error) {
    console.error(error);
    response.writeHead(500).end();
  }
}).listen(port, 'localhost', () => console.log(`Такт открыт на http://localhost:${port}`));
