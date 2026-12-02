// builds the page, rebuilds it when a source file changes, and serves it on this machine only.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const page = 'dist/index.html';
const port = Number(process.env.PORT ?? 5391);
const url = `http://localhost:${port}`;

const server = createServer(async (req, res) => {
  if (req.url.split('?')[0] !== '/') {
    res.writeHead(404).end();
    return;
  }
  try {
    const html = await readFile(page);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(html);
  } catch (err) {
    if (err.code !== 'ENOENT') console.error(err);
    res.writeHead(503, { 'content-type': 'text/plain', refresh: '1' }).end('Building the page, one moment.');
  }
});

server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${port} is taken. Try: PORT=${port + 1} yarn start` : err);
  process.exit(1);
});

server.listen(port, 'localhost', () => {
  console.log(`Touch Grass: ${url} (refresh after an edit, ctrl-c to stop)`);
  const build = spawn('rollup', ['-c', '-w', '--no-watch.clearScreen'], { stdio: 'inherit' });
  const stop = () => {
    build.kill();
    process.exit(0);
  };
  build.on('error', (err) => {
    console.error('could not start the build', err);
    process.exit(1);
  });
  build.on('exit', (code) => process.exit(code ?? 1));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
});
