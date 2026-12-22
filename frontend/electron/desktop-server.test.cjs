const assert = require("node:assert/strict");
const { createServer: createHttpServer } = require("node:http");
const { after, before, test } = require("node:test");
const path = require("node:path");
const { readdir, readFile } = require("node:fs/promises");
const { createDesktopServer, listenDesktop } = require("./desktop-server.cjs");

const appUiDir = path.resolve(__dirname, "../dist");
let backend;
let desktop;
let backendPort;
let desktopPort;

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

before(async () => {
  backend = createHttpServer((request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ method: request.method, url: request.url }));
  });
  backendPort = await listen(backend);
  desktop = createDesktopServer({ appUiDir, backendPort });
  desktopPort = await listen(desktop);
});

after(async () => {
  await Promise.all(
    [backend, desktop].map(
      (server) =>
        new Promise((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        ),
    ),
  );
});

test("renders the TanStack Start application", async () => {
  const response = await fetch(`http://127.0.0.1:${desktopPort}/`);
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(html, /Compta|Mes entreprises/);
});

test("proxies API requests to the local backend", async () => {
  const response = await fetch(`http://127.0.0.1:${desktopPort}/api/health`);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    method: "GET",
    url: "/api/health",
  });
});

test("serves built frontend assets", async () => {
  const assets = await readdir(path.join(appUiDir, "client/assets"));
  const asset = assets.find((name) => name.endsWith(".css"));
  assert.ok(asset);
  const expected = await readFile(path.join(appUiDir, "client/assets", asset));
  const response = await fetch(
    `http://127.0.0.1:${desktopPort}/assets/${asset}`,
  );

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/css/);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected);
});

test("reuses the desktop origin and falls back when the port is busy", async () => {
  const server = createHttpServer();
  try {
    await listenDesktop(server, desktopPort);
    const fallback = server.address().port;
    assert.notEqual(fallback, desktopPort);
    await new Promise((resolve) => server.close(resolve));
    await listenDesktop(server, fallback);
    assert.equal(server.address().port, fallback);
  } finally {
    server.close();
  }
});
