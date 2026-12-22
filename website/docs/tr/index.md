---
pageType: home
title: Webmaster Gateway
hero:
  name: Webmaster Gateway
  text: Arama motorlarının webmaster araçları için kendi sunucunuzda tek geçit
  tagline: Google Search Console, Bing, Yandex, IndexNow, Naver, Seznam ve Baidu; REST, CLI ve MCP üzerinden.
  actions:
    - theme: brand
      text: Başlayın
      link: /guide/getting-started
    - theme: alt
      text: Nasıl çalışır
      link: /guide/introduction
  image:
    src: /logo.svg
    alt: Webmaster Gateway logosu
features:
  - title: Yapay zekâ ajanları için MCP sunucusu
    details: webmaster-gateway mcp komutu açık olan her işlemi bir stdio MCP aracı olarak sunar.
    link: /guide/mcp
  - title: Paralel ve toplu CLI
    details: Bir işlemi birden fazla sağlayıcıda veya farklı isteklerden oluşan bir JSON listesini sıralı sonuç ve çıkış koduyla çalıştırın.
    link: /guide/cli
  - title: OpenAPI 3.1 ile REST API
    details: Her işlem /v1/{provider}/{account}/{operation} altında, GET /openapi.json ile tanımlı.
    link: /guide/http-api
  - title: Dokuz sağlayıcı, tek şema
    details: Search Console, Indexing API, Bing (57 işlem), Yandex, IndexNow, Naver, Seznam, Baidu ve teknik SEO denetimleri.
    link: /providers/
  - title: Yazma varsayılan kapalı
    details: Yazma için ALLOW_WRITES=true, silme için ayrıca ALLOW_DELETES=true gerekir. Sonucu belirsiz yazmalar tekrarlanmaz.
    link: /guide/configuration
  - title: Sınırlarıyla birlikte raporlar
    details: JSON, CSV veya Markdown; dönem, saat dilimi, sağlayıcının HTTP durumu ve veri eksikse nedeni.
    link: /reference/reports
---
