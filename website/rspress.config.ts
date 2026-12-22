import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@rspress/core';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = 'https://github.com/ramazansancar/webmaster-gateway';

export default defineConfig({
  root: path.join(here, 'docs'),
  // GitHub Pages serves the project site under /webmaster-gateway/
  base: '/webmaster-gateway/',
  siteOrigin: 'https://ramazansancar.github.io',
  title: 'Webmaster Gateway',
  description:
    'Self-hosted gateway for Google Search Console, Bing Webmaster Tools, Yandex, IndexNow, Naver, Seznam and Baidu, with REST, CLI and MCP interfaces.',
  icon: '/logo.svg',
  logo: '/logo.svg',
  logoText: 'Webmaster Gateway',
  lang: 'en',
  locales: [
    { lang: 'en', label: 'English' },
    { lang: 'tr', label: 'Türkçe' },
  ],
  route: { cleanUrls: true },
  globalStyles: path.join(here, 'styles/theme.css'),
  themeConfig: {
    socialLinks: [
      { icon: 'github', mode: 'link', content: repo },
      { icon: 'npm', mode: 'link', content: 'https://www.npmjs.com/package/webmaster-gateway' },
    ],
    editLink: { docRepoBaseUrl: repo + '/tree/main/website/docs' },
    lastUpdated: true,
  },
  markdown: {
    defaultWrapCode: true,
  },
});
