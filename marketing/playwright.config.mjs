import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  reporter: [['list'], ['html',{open:'never'}]],
  use: { baseURL: 'http://127.0.0.1:4173', trace:'retain-on-failure' },
  webServer:{ command:'python3 -m http.server 4173 --bind 127.0.0.1 --directory '+(process.env.GATEWAY_COMBINED_QA ? '../vercel-public' : 'out'),url:'http://127.0.0.1:4173',reuseExistingServer:false },
  projects: ['chromium','webkit'].flatMap(browserName => [320,390,1280].map(width=>({name:browserName+'-'+width,use:{browserName,viewport:{width,height:width===1280?900:844},isMobile:width!==1280,hasTouch:width!==1280}}))),
});
