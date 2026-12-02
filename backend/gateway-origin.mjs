// Explicit production aliases only; never trust an arbitrary Host or forwarded header.
const productionOrigins = new Set(["https://model-gateway-two.vercel.app", "https://elephantgateway.com"]);
export function allowedGatewayOrigin(configured, requested) {
  if (typeof configured !== "string" || !/^https:\/\/[a-z0-9.-]+$/.test(configured)) return false;
  return requested === configured || (productionOrigins.has(configured) && productionOrigins.has(requested));
}
