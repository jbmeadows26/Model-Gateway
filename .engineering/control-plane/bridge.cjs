// Only loopback -> mounted Unix socket; no external network.
const http = require("node:http");
const server = http.createServer((req, res) => {
  const out = http.request({socketPath:"/proxy/inference.sock",path:req.url,
    method:req.method,headers:req.headers}, upstream => {
      res.writeHead(upstream.statusCode, upstream.headers);
      upstream.pipe(res);
    });
  out.on("error", () => {res.writeHead(502);res.end("proxy unavailable");});
  req.pipe(out);
});
server.listen(8765,"127.0.0.1");
