export default {
  output: 'export',
  // Only the consolidated isolated candidate generates private licensing maps.
  productionBrowserSourceMaps: process.env.EG_PRIVATE_LICENSE_MAPS === '1',
  poweredByHeader: false,
  trailingSlash: true,
  basePath: process.env.GATEWAY_MARKETING_BASE_PATH || '',
};
