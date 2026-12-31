import { createServer } from "node:http";
createServer((q, r) => { let b = ""; q.on("data", c => b += c); q.on("end", () => {
  if (b) console.log(b);
  r.setHeader("content-type", "application/json"); r.end(JSON.stringify({ show: ["same_part"] })); }); }).listen(4900, "127.0.0.1");
