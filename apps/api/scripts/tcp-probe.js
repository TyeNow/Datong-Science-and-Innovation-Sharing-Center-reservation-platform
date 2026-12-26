const net = require("net");

const HOST = process.env.PG_HOST || "49.234.18.17";
const PORT = Number(process.env.PG_PORT || 5432);
const TIMEOUT_MS = 8000;

const sock = net.connect({ host: HOST, port: PORT });
let done = false;

function finish(ok, msg) {
  if (done) return;
  done = true;
  try { sock.destroy(); } catch (e) {}
  console.log(msg);
  process.exit(ok ? 0 : 1);
}

sock.setTimeout(TIMEOUT_MS);
sock.on("connect", () => finish(true, `TCP_OK ${HOST}:${PORT}`));
sock.on("timeout", () => finish(false, `TCP_TIMEOUT ${HOST}:${PORT} after ${TIMEOUT_MS}ms`));
sock.on("error", (e) => finish(false, `TCP_ERROR ${HOST}:${PORT} ${e.code || e.message}`));
