import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:https";
import { request as httpRequest } from "node:http";

const knownCert = "/usr/local/share/shiftmesh-dev/local.crt";
const directory = "/tmp/shiftmesh-e2e-proxy";
const certPath = `${directory}/cert.pem`;
const keyPath = `${directory}/key.pem`;

function listening() {
  const result = spawnSync("ss", ["-ltn"], { encoding: "utf8" });
  return result.stdout.includes(":8443");
}

if (process.argv.includes("--serve")) {
  const server = createServer(
    {
      cert: readFileSync(certPath),
      key: readFileSync(keyPath),
    },
    (req, res) => {
      const upstream = httpRequest(
        {
          hostname: "127.0.0.1",
          port: 54321,
          path: req.url,
          method: req.method,
          headers: { ...req.headers, host: "127.0.0.1:54321" },
        },
        (proxied) => {
          res.writeHead(proxied.statusCode ?? 502, proxied.headers);
          proxied.pipe(res);
        },
      );
      upstream.on("error", () => {
        res.writeHead(502);
        res.end();
      });
      req.pipe(upstream);
    },
  );
  server.listen(8443, "127.0.0.1");
} else if (listening()) {
  if (!existsSync(knownCert)) {
    console.error("127.0.0.1:8443 is open, but the local CA file is missing");
    process.exit(1);
  }
  console.log(knownCert);
} else {
  mkdirSync(directory, { recursive: true });
  const generated = spawnSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-keyout",
      keyPath,
      "-out",
      certPath,
      "-days",
      "1",
      "-nodes",
      "-subj",
      "/CN=127.0.0.1",
      "-addext",
      "subjectAltName=IP:127.0.0.1",
    ],
    { stdio: "ignore" },
  );
  if (generated.status !== 0) {
    console.error("Could not create a local certificate for 127.0.0.1:8443");
    process.exit(generated.status ?? 1);
  }
  const child = spawn(process.execPath, [new URL(import.meta.url).pathname, "--serve"], {
    detached: true,
    stdio: "ignore",
  });
  child.unref();
  for (let attempt = 0; attempt < 20 && !listening(); attempt += 1) {
    spawnSync("sleep", ["0.1"]);
  }
  if (!listening()) {
    console.error("The local https proxy did not listen on 127.0.0.1:8443");
    process.exit(1);
  }
  console.log(certPath);
}
