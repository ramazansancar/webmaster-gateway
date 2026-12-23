# webmaster-gateway

<p align="center">
  <img src="https://raw.githubusercontent.com/ramazansancar/webmaster-gateway/main/docs/assets/hero.tr.svg" alt="Webmaster Gateway: yapay zekâ ajanları, CLI ve uygulamalar Google Search Console, Bing, Yandex, IndexNow, Naver, Seznam, Baidu ve teknik SEO denetimlerine kendi sunucunuzdaki tek bir geçitten ulaşır" width="100%">
</p>

<p align="center"><b>Yapay zekâ ajanınıza sorun, CLI ile betik yazın ya da REST API'yi çağırın. Kendi sunucunuzdaki tek bir geçit, sitelerinizi Google Search Console, Bing, Yandex, IndexNow, Naver, Seznam ve Baidu'da okur ve yönetir.</b></p>

<div align="center">

[![CI](https://github.com/ramazansancar/webmaster-gateway/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ramazansancar/webmaster-gateway/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/webmaster-gateway?style=flat-square)](https://www.npmjs.com/package/webmaster-gateway)
[![npm downloads](https://img.shields.io/npm/dm/webmaster-gateway?style=flat-square)](https://npm-stat.com/charts.html?package=webmaster-gateway)
[![Node.js](https://img.shields.io/node/v/webmaster-gateway?style=flat-square)](https://nodejs.org/)
[![License](https://img.shields.io/npm/l/webmaster-gateway?style=flat-square)](./LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/ramazansancar/webmaster-gateway?style=flat-square)](https://github.com/ramazansancar/webmaster-gateway/stargazers)
[![Last commit](https://img.shields.io/github/last-commit/ramazansancar/webmaster-gateway?style=flat-square)](https://github.com/ramazansancar/webmaster-gateway/commits/main)
[![Platforms](https://img.shields.io/badge/Linux%20%7C%20macOS%20%7C%20Windows-4493F8?style=flat-square)](https://ramazansancar.github.io/webmaster-gateway/tr/guide/getting-started)
[![MCP](https://img.shields.io/badge/MCP-stdio-6e56cf?style=flat-square)](https://ramazansancar.github.io/webmaster-gateway/tr/guide/mcp)
[![OpenAPI](https://img.shields.io/badge/OpenAPI-3.1-6BA539?style=flat-square&logo=openapiinitiative&logoColor=white)](https://ramazansancar.github.io/webmaster-gateway/tr/guide/http-api)
[![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?style=flat-square&logo=docker&logoColor=white)](https://ramazansancar.github.io/webmaster-gateway/tr/guide/deployment)
<br>
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/18591/badge)](https://www.bestpractices.dev/projects/18591)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/ramazansancar/webmaster-gateway/badge)](https://scorecard.dev/viewer/?uri=github.com/ramazansancar/webmaster-gateway)
[![Socket](https://socket.dev/api/badge/npm/package/webmaster-gateway)](https://socket.dev/npm/package/webmaster-gateway)
[![Bundlephobia](https://img.shields.io/bundlephobia/minzip/webmaster-gateway?style=flat-square)](https://bundlephobia.com/package/webmaster-gateway)
[![Snyk](https://snyk.io/test/npm/webmaster-gateway/badge.svg)](https://security.snyk.io/package/npm/webmaster-gateway)
[![npmgraph](https://img.shields.io/badge/npmgraph-dependency%20graph-cb3837?style=flat-square&logo=npm)](https://npmgraph.js.org/?q=webmaster-gateway)

[Belgeler](https://ramazansancar.github.io/webmaster-gateway/tr/) · [Hızlı başlangıç](#hızlı-başlangıç) · [Sağlayıcılar](#sağlayıcılar) · [English](README.md)

</div>

## Neler yapabilirsiniz

- **Sitelerinizi yapay zekâ ajanına sorun.** `webmaster-gateway mcp` komutunu Claude, Cursor veya herhangi bir MCP istemcisine bağlayın. Ajan bu haftanın Google tıklamalarını geçen haftayla karşılaştırabilir (`google_compare`), bir sayfanın Bing ve Seznam'da dizinde olup olmadığına bakabilir (`bing_url_info`, `seznam_document`) veya Google'ın üretken yapay zekâ performansını okuyabilir (`scope: "generativeAi"`).
- **Raporları terminalden alın.** `webmaster-gateway google queries --input '{"days":28,"format":"md"}' --raw` bir Markdown tablosu yazar. `webmaster-gateway "google,bing,yandex" sites` aynı işlemi birden fazla motorda paralel çalıştırır, `batch` farklı isteklerden oluşan bir JSON listesi alır.
- **Panel ve betiklere sunun.** `webmaster-gateway serve` her işlemi `/v1/{provider}/{account}/{operation}` altında açar ve `GET /openapi.json` ile tanımlar.
- **Kontrol sizde kalır.** Yazma ve silme siz açana kadar kapalıdır. Kimlik bilgileri sunucunuzda kalır. Kota, yeniden deneme ve önbellek her sağlayıcının belgelenmiş sınırlarına uyar, hatalar sağlayıcının HTTP durumunu korur.

## Hızlı başlangıç

Node.js 22.18 veya üstü gerekir.

```sh
npm install -g webmaster-gateway
webmaster-gateway providers
webmaster-gateway seo url_check --input '{"url":"https://example.com/"}'
```

Komut bulunduğunuz dizindeki `.env` dosyasını veya `ENV_FILE` ile verilen dosyayı okur. [`.env.example`](.env.example) dosyasından başlayın ve yalnız kullandığınız sağlayıcıları doldurun; her [sağlayıcı sayfası](https://ramazansancar.github.io/webmaster-gateway/tr/providers/) kendi değişkenlerini listeler. Kurmadan: `npx -y webmaster-gateway providers`.

**MCP** — sunucuyu Claude, Cursor veya herhangi bir MCP istemcisine ekleyin ([ayrıntı](https://ramazansancar.github.io/webmaster-gateway/tr/guide/mcp)):

```json
{
  "mcpServers": {
    "webmaster": {
      "command": "npx",
      "args": ["-y", "webmaster-gateway", "mcp"],
      "env": { "ENV_FILE": "/home/user/webmaster/.env" }
    }
  }
}
```

**HTTP API** — `webmaster-gateway serve`, ardından `curl -fsS http://127.0.0.1:8787/health` ([ayrıntı](https://ramazansancar.github.io/webmaster-gateway/tr/guide/http-api)).

**Docker** — imaj GitHub Container Registry'de `linux/amd64` ve `linux/arm64` için yayımlanır ([ayrıntı](https://ramazansancar.github.io/webmaster-gateway/tr/guide/deployment)):

```sh
docker run --rm -p 127.0.0.1:8787:8787 \
  -e HOST=0.0.0.0 -e COMPOSE_LOOPBACK_ONLY=true \
  --env-file .env -v "$PWD/secrets:/app/secrets:ro" \
  --read-only --cap-drop ALL \
  ghcr.io/ramazansancar/webmaster-gateway:latest
```

## Sağlayıcılar

| Sağlayıcı | Kimlik | İşlem |
| --- | --- | --- |
| [Google Search Console](https://ramazansancar.github.io/webmaster-gateway/tr/providers/google/search-console) | `google` | 17 |
| [Google Indexing API](https://ramazansancar.github.io/webmaster-gateway/tr/providers/google/indexing) | `google_indexing` | 3 |
| [Bing Webmaster Tools](https://ramazansancar.github.io/webmaster-gateway/tr/providers/bing) | `bing` | 57 |
| [Yandex Webmaster](https://ramazansancar.github.io/webmaster-gateway/tr/providers/yandex) | `yandex` | 16 |
| [IndexNow](https://ramazansancar.github.io/webmaster-gateway/tr/providers/indexnow) | `indexnow` | 2 |
| [Naver Search Advisor](https://ramazansancar.github.io/webmaster-gateway/tr/providers/naver) | `naver` | 3 |
| [Seznam Webmaster](https://ramazansancar.github.io/webmaster-gateway/tr/providers/seznam) | `seznam` | 6 |
| [Baidu](https://ramazansancar.github.io/webmaster-gateway/tr/providers/baidu) | `baidu` | 3 |
| [Technical SEO](https://ramazansancar.github.io/webmaster-gateway/tr/providers/seo) | `seo` | 3 |

Yazma ve silme, `ALLOW_WRITES` / `ALLOW_DELETES` açılana kadar kapalıdır. Henüz entegrasyonu olmayan motorlar: [diğer motorlar ve adaylar](https://ramazansancar.github.io/webmaster-gateway/tr/providers/candidates).

## Belgeler

| Konu | Sayfa |
| --- | --- |
| Kurulum, ilk okumalar | [Başlangıç](https://ramazansancar.github.io/webmaster-gateway/tr/guide/getting-started) |
| Kimlik bilgileri, birden fazla hesap, yazma güvenliği | [Yapılandırma](https://ramazansancar.github.io/webmaster-gateway/tr/guide/configuration) |
| Arayüzler | [CLI](https://ramazansancar.github.io/webmaster-gateway/tr/guide/cli) · [HTTP API](https://ramazansancar.github.io/webmaster-gateway/tr/guide/http-api) · [MCP](https://ramazansancar.github.io/webmaster-gateway/tr/guide/mcp) |
| Docker, HTTPS, uzak erişim | [Dağıtım](https://ramazansancar.github.io/webmaster-gateway/tr/guide/deployment) |
| Hata kodları, rapor alanları, sınırlar | [Hatalar](https://ramazansancar.github.io/webmaster-gateway/tr/reference/errors) · [Raporlar](https://ramazansancar.github.io/webmaster-gateway/tr/reference/reports) · [Sınırlar](https://ramazansancar.github.io/webmaster-gateway/tr/reference/limits) |
| Gerçek hesaplarla neler denendi | [Canlı doğrulama](https://ramazansancar.github.io/webmaster-gateway/tr/reference/verification) |

## Geliştirme

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
```

Kontroller ve test politikası için [CONTRIBUTING.md](CONTRIBUTING.md), güvenlik açığını özel olarak bildirmek için [SECURITY.md](SECURITY.md).

## Lisans

[MIT](LICENSE)

## Katkıda bulunanlar

<a href="https://github.com/ramazansancar/webmaster-gateway/graphs/contributors">
  <img alt="Webmaster Gateway katkıda bulunanları" src="https://contrib.rocks/image?repo=ramazansancar/webmaster-gateway" />
</a>

## Yıldız geçmişi

<a href="https://www.star-history.com/#ramazansancar/webmaster-gateway&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=ramazansancar/webmaster-gateway&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=ramazansancar/webmaster-gateway&type=Date" />
    <img alt="ramazansancar/webmaster-gateway için GitHub yıldız geçmişi grafiği" src="https://api.star-history.com/svg?repos=ramazansancar/webmaster-gateway&type=Date" />
  </picture>
</a>
