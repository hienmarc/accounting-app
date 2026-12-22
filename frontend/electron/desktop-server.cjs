const { once } = require("node:events");
const { createServer } = require("node:http");
const { createReadStream } = require("node:fs");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { Readable } = require("node:stream");

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function proxyApi(request, response, backendPort) {
  const upstream = require("node:http").request(
    {
      hostname: "127.0.0.1",
      port: backendPort,
      path: request.url,
      method: request.method,
      headers: {
        ...request.headers,
        host: `127.0.0.1:${backendPort}`,
      },
    },
    (upstreamResponse) => {
      response.writeHead(
        upstreamResponse.statusCode || 502,
        upstreamResponse.headers,
      );
      upstreamResponse.pipe(response);
    },
  );
  upstream.on("error", (error) => {
    console.error("API proxy failed:", error);
    if (!response.headersSent) {
      response.writeHead(502, { "content-type": "application/json" });
      response.end(
        JSON.stringify({ detail: "L’API locale est indisponible." }),
      );
    }
  });
  request.pipe(upstream);
}

async function serveAsset(request, response, clientRoot) {
  let assetPath;
  try {
    assetPath = path.resolve(
      clientRoot,
      `.${decodeURIComponent(new URL(request.url, "http://localhost").pathname)}`,
    );
  } catch {
    response.writeHead(400).end();
    return;
  }

  if (!assetPath.startsWith(`${clientRoot}${path.sep}`)) {
    response.writeHead(404).end();
    return;
  }

  try {
    const stat = await fs.stat(assetPath);
    if (!stat.isFile()) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      "content-length": stat.size,
      "content-type":
        MIME_TYPES[path.extname(assetPath)] || "application/octet-stream",
      "x-content-type-options": "nosniff",
    });
    createReadStream(assetPath).pipe(response);
  } catch (error) {
    if (error.code === "ENOENT") {
      response.writeHead(404).end();
      return;
    }
    console.error("Unable to read frontend asset:", error);
    response.writeHead(500).end();
  }
}

async function loadServerEntry(serverFile) {
  const module = await import(pathToFileURL(serverFile).href);
  if (typeof module.default?.fetch !== "function") {
    throw new Error(
      `TanStack Start server entry has no fetch handler: ${serverFile}`,
    );
  }
  return module.default;
}

function createDesktopServer({ appUiDir, backendPort }) {
  const clientRoot = path.resolve(appUiDir, "client");
  const serverEntry = loadServerEntry(
    path.resolve(appUiDir, "server/server.js"),
  );

  return createServer(async (request, response) => {
    if (request.url === "/api" || request.url.startsWith("/api/")) {
      proxyApi(request, response, backendPort);
      return;
    }

    if (request.url.startsWith("/assets/")) {
      await serveAsset(request, response, clientRoot);
      return;
    }

    try {
      const handler = await serverEntry;
      const headers = new Headers();
      for (const [name, value] of Object.entries(request.headers)) {
        if (value !== undefined) {
          headers.set(name, Array.isArray(value) ? value.join(", ") : value);
        }
      }

      const method = request.method || "GET";
      const init = { method, headers };
      if (method !== "GET" && method !== "HEAD") {
        init.body = Readable.toWeb(request);
        init.duplex = "half";
      }

      const result = await handler.fetch(
        new Request(`http://${request.headers.host}${request.url}`, init),
      );
      response.writeHead(result.status, Object.fromEntries(result.headers));
      if (result.body) {
        Readable.fromWeb(result.body).pipe(response);
      } else {
        response.end();
      }
    } catch (error) {
      console.error("Unable to render desktop route:", error);
      if (!response.headersSent) {
        response.writeHead(500, {
          "content-type": "text/plain; charset=utf-8",
        });
      }
      response.end("Impossible de charger l’application.");
    }
  });
}

// Keep the same localStorage origin across launches when possible.
async function listenDesktop(server, port = 43872) {
  try {
    await once(server.listen(port, "127.0.0.1"), "listening");
  } catch (error) {
    if (error.code !== "EADDRINUSE" && error.code !== "EACCES") throw error;
    await once(server.listen(0, "127.0.0.1"), "listening");
  }
}

module.exports = { createDesktopServer, listenDesktop };
