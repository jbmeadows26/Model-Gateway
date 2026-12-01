import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  workers: 1,
  retries: 0,
  timeout: 25000,
  globalTimeout: 180000,
  expect: { timeout: 5000 },
  reporter: [['list'], ['html',{open:'never'}]],
  use: { baseURL: 'http://127.0.0.1:4173', trace:'retain-on-failure', navigationTimeout: 10000, actionTimeout: 7000 },
  webServer:{ command:'python3 -m http.server 4173 --bind 127.0.0.1 --directory '+(process.env.GATEWAY_COMBINED_QA ? '../vercel-public' : 'out'),url:'http://127.0.0.1:4173',reuseExistingServer:false, timeout: 20000, stdout:'pipe', stderr:'pipe' },
  projects: ['chromium','webkit'].flatMap(browserName => [320,390,1280].map(width=>({name:browserName+'-'+width,use:{browserName,viewport:{width,height:width===1280?900:844},isMobile:width!==1280,hasTouch:width!==1280}}))),
});
