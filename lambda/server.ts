import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Application } from "./application";

function requestBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

export function createApiServer(application: Application) {
  return createServer(async (request: IncomingMessage, response: ServerResponse) => {
    try {
      const url = new URL(request.url ?? "/", "http://localhost");
      const headers: Record<string, string | undefined> = {};
      for (const [name, value] of Object.entries(request.headers)) {
        headers[name.toLowerCase()] = Array.isArray(value) ? value.join("; ") : value;
      }

      const result = await application({
        method: request.method ?? "GET",
        path: url.pathname,
        headers,
        body: await requestBody(request),
      });
      response.writeHead(result.statusCode, {
        ...result.headers,
        ...(result.cookies ? { "set-cookie": result.cookies } : {}),
      });
      response.end(result.body);
    } catch {
      response.writeHead(500, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "The local API could not complete the request." }));
    }
  });
}

export async function listen(
  application: Application,
  port: number,
  hostname = "127.0.0.1",
) {
  const server = createApiServer(application);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, hostname, () => resolve());
  });
  const address = server.address() as AddressInfo;
  return { server, port: address.port, hostname };
}
