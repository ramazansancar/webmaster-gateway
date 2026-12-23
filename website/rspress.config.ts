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
  // The page description comes from the locale entries below (a top-level description would
  // override both languages).
  icon: '/logo.svg',
  logo: '/logo.svg',
  logoText: 'Webmaster Gateway',
  lang: 'en',
  locales: [
    { lang: 'en', label: 'English', description: 'Self-hosted gateway for Google Search Console, Bing Webmaster Tools, Yandex, IndexNow, Naver, Seznam and Baidu, with REST, CLI and MCP interfaces.' },
    {
      lang: 'tr',
      label: 'Türkçe',
      description:
        'Google Search Console, Bing Webmaster Tools, Yandex, IndexNow, Naver, Seznam ve Baidu için REST, CLI ve MCP arayüzlü, kendi sunucunuzda çalışan geçit.',
    },
  ],
  route: { cleanUrls: true },
  // Umami analytics for the docs site only (cookieless page views and the recorder); the gateway
  // itself sends no telemetry.
  head: [
    // Google Search Console ownership verification for the docs site
    '<meta name="google-site-verification" content="NRA-9EiJfBJdOkJebXgx3ucloQn2qWJ05sxlP03a_vI" />',
    '<script defer src="https://s.benitaniapp.com/script.js" data-website-id="43ffffce-6622-4681-8941-6d6e4e5c842a"></script>',
    '<script defer src="https://s.benitaniapp.com/recorder.js" data-website-id="43ffffce-6622-4681-8941-6d6e4e5c842a"></script>',
  ],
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
