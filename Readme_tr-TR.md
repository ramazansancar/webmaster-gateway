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
[![Socket](https://socket.dev/api/badge/npm/package/webmaster-gateway)](https://socket.dev/npm/package/webmaster-gateway)
[![Bundlephobia](https://img.shields.io/bundlephobia/minzip/webmaster-gateway?style=flat-square)](https://bundlephobia.com/package/webmaster-gateway)
[![Snyk](https://snyk.io/test/npm/webmaster-gateway/badge.svg)](https://security.snyk.io/package/npm/webmaster-gateway)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/18591/badge)](https://www.bestpractices.dev/projects/18591)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/ramazansancar/webmaster-gateway/badge)](https://scorecard.dev/viewer/?uri=github.com/ramazansancar/webmaster-gateway)
[![npmgraph](https://img.shields.io/badge/npmgraph-dependency%20graph-cb3837?style=flat-square&logo=npm)](https://npmgraph.js.org/?q=webmaster-gateway)
[![GitHub stars](https://img.shields.io/github/stars/ramazansancar/webmaster-gateway?style=flat-square)](https://github.com/ramazansancar/webmaster-gateway/stargazers)
[![Last commit](https://img.shields.io/github/last-commit/ramazansancar/webmaster-gateway?style=flat-square)](https://github.com/ramazansancar/webmaster-gateway/commits/main)
[![Platforms](https://img.shields.io/badge/Linux%20%7C%20macOS%20%7C%20Windows-4493F8?style=flat-square)](#npm-paketi)
[![MCP](https://img.shields.io/badge/MCP-stdio-6e56cf?style=flat-square)](#mcp-kurulumu)
[![OpenAPI](https://img.shields.io/badge/OpenAPI-3.1-6BA539?style=flat-square&logo=openapiinitiative&logoColor=white)](#http-openapi-ve-raporlar)
[![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?style=flat-square&logo=docker&logoColor=white)](#docker-compose)

[İlk kurulum](#i̇lk-kurulum) · [MCP](#mcp-kurulumu) · [Sağlayıcılar](#sağlayıcıları-bağlama) · [Belgeler](https://ramazansancar.github.io/webmaster-gateway/tr/) · [English](README.md)

</div>

## Neler yapabilirsiniz

- **Sitelerinizi yapay zekâ ajanına sorun.** `webmaster-gateway mcp` komutunu Claude, Cursor veya herhangi bir MCP istemcisine bağlayın. Ajan bu haftanın Google tıklamalarını geçen haftayla karşılaştırabilir (`google_compare`), bir sayfanın Bing ve Seznam'da dizinde olup olmadığına bakabilir (`bing_url_info`, `seznam_document`) veya Google'ın üretken yapay zekâ performansını okuyabilir (`scope: "generativeAi"`).
- **Raporları terminalden alın.** `webmaster-gateway google queries --input '{"days":28,"format":"md"}' --raw` bir Markdown tablosu yazar. `webmaster-gateway "google,bing,yandex" sites` aynı işlemi birden fazla motorda paralel çalıştırır, `batch` farklı isteklerden oluşan bir JSON listesi alır.
- **Panel ve betiklere sunun.** `webmaster-gateway serve` her işlemi `/v1/{provider}/{account}/{operation}` altında açar ve `GET /openapi.json` ile tanımlar.
- **Kontrol sizde kalır.** Yazma ve silme siz açana kadar kapalıdır. Kimlik bilgileri sunucunuzda kalır. Kota, yeniden deneme ve önbellek her sağlayıcının belgelenmiş sınırlarına uyar, hatalar sağlayıcının HTTP durumunu korur.

Google Indexing API ayrıdır ve kapalı başlar. Teknik SEO denetimleri sağlayıcı kimliği gerektirmez. [Sağlayıcı sayfaları](https://ramazansancar.github.io/webmaster-gateway/tr/providers/) erişimi, uç başına kotaları ve ücret kaynaklarını; [Diğer motorlar ve adaylar](https://ramazansancar.github.io/webmaster-gateway/tr/providers/candidates) bölgesel motorları ve eklenti adaylarını gösterir.

## İlk kurulum

Node.js 22.18 veya üstü ve pnpm 10.34.10 gerekir. En son güvenlik güncellemesini içeren destekli Node.js sürümünü kullanın.

### Linux ve macOS

```sh
cp .env.example .env
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Başka bir terminalde sağlayıcı listesini ve ilk okumayı deneyin.

```sh
curl -fsS http://127.0.0.1:8787/providers
curl -fsS http://127.0.0.1:8787/v1/seo/default/url_check \
  -H 'Content-Type: application/json' \
  --data '{"url":"https://example.com/"}'
pnpm cli providers
```

### Windows CMD

```bat
copy .env.example .env
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Başka bir CMD penceresinde aynı okumayı yapabilirsiniz.

```bat
curl.exe -fsS http://127.0.0.1:8787/providers
curl.exe -fsS http://127.0.0.1:8787/v1/seo/default/url_check ^
  -H "Content-Type: application/json" ^
  --data "{\"url\":\"https://example.com/\"}"
pnpm cli providers
```

PowerShell kullanıyorsanız `copy` yerine `Copy-Item .env.example .env`, `pnpm` yerine `pnpm.cmd` çalıştırabilirsiniz. HTTP için `Invoke-RestMethod 'http://127.0.0.1:8787/providers'` bir alternatiftir.

### npm paketi

Depoyu indirmeden çalıştırmak için yayımlanan paketi kurun. `webmaster-gateway` komutu CLI işlemlerini çalıştırır, `webmaster-gateway serve` HTTP API'yi, `webmaster-gateway mcp` stdio MCP sunucusunu başlatır.

```sh
npm install -g webmaster-gateway
webmaster-gateway providers
webmaster-gateway serve
```

Komutlar bulunduğunuz dizindeki `.env` dosyasını veya `ENV_FILE` ile verilen dosyayı okur. Bu dosyadaki göreli kimlik bilgisi yolları dosyanın kendi dizinine göre çözülür. Pakette de bulunan [`.env.example`](.env.example) dosyasından başlayın. Aynı komutlar Windows CMD ve PowerShell'de de çalışır. Kurmadan tek komut çalıştırmak için `npx -y webmaster-gateway providers` kullanın.

### Docker Compose

```sh
docker compose up -d --build
docker compose logs gateway
docker compose exec -T gateway node dist/src/cli.js providers
```

Compose, ana makinede `127.0.0.1:8787` adresine yayın yapar. Ana makine portunu `GATEWAY_HTTP_PORT` ile değiştirebilirsiniz. Compose'un oluşturduğu özel dağıtım ağına sadece güvendiğiniz container'ları bağlayın. Google JSON, sertifika ve hesap eşleme dosyalarını `secrets/` altına koyun. Compose bu klasörü `/app/secrets` altında salt okunur bağlar. `GOOGLE_SERVICE_ACCOUNT_FILE=./secrets/google.json` hem yerel hem container çalışma dizininde çalışır. Linux'ta dosya izinlerini container'daki `node` kullanıcısının okuyabileceği şekilde düzenleyin.

### Hazır imaj

`main` dalına her push `ghcr.io/ramazansancar/webmaster-gateway:edge` imajını, her `v*` etiketi sürüm etiketlerini ve `latest` imajını `linux/amd64` ve `linux/arm64` için yayımlar.

```sh
docker run --rm -p 127.0.0.1:8787:8787 \
  -e HOST=0.0.0.0 -e COMPOSE_LOOPBACK_ONLY=true \
  --env-file .env -v "$PWD/secrets:/app/secrets:ro" \
  --read-only --cap-drop ALL \
  ghcr.io/ramazansancar/webmaster-gateway:latest
```

`COMPOSE_LOOPBACK_ONLY=true`, ana makine portu `127.0.0.1` üzerinde kaldığı sürece kapsayıcının `API_TOKEN` olmadan `0.0.0.0` adresinde dinlemesine izin verir. CLI veya MCP için aynı imajda `-i` ile `node dist/src/cli.js <argümanlar>` veya `node dist/src/cli.js mcp` çalıştırın.

### HTTPS dağıtımı

Ters vekil veya doğrudan Node TLS kurulumu için [dağıtım rehberini](https://ramazansancar.github.io/webmaster-gateway/tr/guide/deployment#https) izleyin. Sağlayıcıya özgü adımlar [Baidu](https://ramazansancar.github.io/webmaster-gateway/tr/providers/baidu#bağlantı) ve [Seznam](https://ramazansancar.github.io/webmaster-gateway/tr/providers/seznam#kurulum) sayfalarında.

## Sağlayıcıları bağlama

| Sağlayıcı | Kurulum | İlk okuma |
| --- | --- | --- |
| Google Search Console | Cloud projesinde Search Console API'yi etkinleştirin. Search Console mülküne servis hesabı e-postasını ekleyin ve `GOOGLE_SERVICE_ACCOUNT_FILE` verin. Alternatif olarak kullanıcı OAuth yenileme üçlüsünü veya `GOOGLE_ACCESS_TOKEN` değerini kullanın. `GOOGLE_SITE_URL` isteğe bağlı varsayılan mülk. Sitemap yazma için `GOOGLE_WRITE_SCOPE=true` ve yazmaya yetkili kimlik gerekir. | `pnpm cli google sites` |
| Google Indexing API | Google Cloud'da ayrı Indexing API'yi etkinleştirin, servis hesabını mülk sahibi yapın ve üretimde tahsis edilen kotayı uygulayın. `ENABLE_GOOGLE_INDEXING=true` ve `GOOGLE_INDEXING_SERVICE_ACCOUNT_FILE` veya `GOOGLE_INDEXING_ACCESS_TOKEN` verin. Önceden uygun bir URL'nin geçmişini `metadata` ile okuyabilirsiniz. | `pnpm cli google_indexing metadata --file inspection.json` |
| Bing | Bing Webmaster Tools ayarlarından API anahtarını alıp `BING_API_KEY` olarak verin. Alternatif olarak `BING_ACCESS_TOKEN` ya da Bing'den alınan `BING_CLIENT_ID`, `BING_CLIENT_SECRET` ve `BING_REFRESH_TOKEN` üçlüsünü kullanın. `BING_SITE_URL` isteğe bağlı. | `pnpm cli bing sites` |
| Yandex | Yandex OAuth'ta uygulama açın. Okuma için `webmaster:hostinfo`, yazma için `webmaster:verify` ve doğrulanmış mülk erişimi sağlayın. Erişim tokenını `YANDEX_ACCESS_TOKEN` ile verin. Gateway normalde `/v4/user` üzerinden kullanıcı kimliğini alır. `YANDEX_USER_ID` isteğe bağlıdır. | `pnpm cli yandex sites` |
| IndexNow | `INDEXNOW_HOST` ve `INDEXNOW_KEY` değerlerini verin. Varsayılan anahtar dosyasını hostun HTTPS kök dizininde `<key>.txt` olarak yayınlayın. Farklı konum için `INDEXNOW_KEY_LOCATION` kullanın. Bildirilecek URL'ler bu konumun dizin kapsamı içinde olmalı. | `pnpm cli indexnow verify_key` |
| Naver | Onaylanmış iş ortağı hesabında Sözleşme/API ekranından Bearer token alın. `NAVER_ACCESS_TOKEN`, bildirime yetkili `NAVER_SITE_URL` ve varsa hesabın `NAVER_DAILY_QUOTA` değerini verin. Verify sadece istek gövdesini kontrol eder. | `pnpm cli naver verify --file naver-verify.json` |
| Seznam | Site özeti, URL örnekleri, URL ayrıntısı ve indeks geçmişi için mülkü doğrulayıp `SEZNAM_SITE_URL` ve `SEZNAM_API_KEY` ayarlarını girin. Anahtarı Seznam Webmaster panelinden alabilirsiniz. Yeniden tarama için mülkte yazma yetkisi gerekir. | `pnpm cli seznam database_info` (anahtarsız), ardından `pnpm cli seznam site` (mülk anahtarıyla) |
| Baidu | Doğrulanmış mülkün standart gönderim panelinden `BAIDU_SITE` ve `BAIDU_TOKEN` değerlerini alın. Standart ve hesapta etkinleştirilmiş hızlı gönderim desteklenir. [Baidu bağlantı ayarını](https://ramazansancar.github.io/webmaster-gateway/tr/providers/baidu#bağlantı) sunucunuzdan doğrulayın. | `pnpm cli baidu quota` |

OAuth ve panel kaynakları [Google Search Console](https://developers.google.com/webmaster-tools/v1/how-tos/authorizing), [Google Indexing](https://developers.google.com/search/apis/indexing-api/v3/prereqs), [Bing OAuth](https://learn.microsoft.com/en-us/bingwebmaster/oauth2), [Yandex OAuth](https://yandex.ru/dev/webmaster/doc/en/tasks/how-to-get-oauth) ve [Naver](https://searchadvisor.naver.com/guide/crawl-request-api) belgelerindedir.

Baidu `quota` işlemi aynı gateway sürecindeki son gönderim yanıtını gösterir. İlk gönderimden önce yalnızca yapılandırılmış sınırlar görünür. Kimlik doğrulaması ancak onaylı bir yazma başarınca teyit edilir.

`inspection.json` için `{"siteUrl":"sc-domain:example.com","url":"https://example.com/jobs/1"}` kullanın. `naver-verify.json` için `{"urls":["https://example.com/article"],"type":"update"}` kullanın. Örnek adresleri doğruladığınız mülkle değiştirin.

### Birden fazla hesap

`ACCOUNTS_FILE=./secrets/accounts.json` ekleyip hesap etiketlerini ortam değişkeni önekleriyle eşleyin.

```json
[
  { "provider": "bing", "id": "agency", "prefix": "AGENCY" },
  { "provider": "google", "id": "editorial", "prefix": "EDITORIAL" }
]
```

Bing örneğinde `AGENCY_BING_API_KEY`, Google örneğinde `EDITORIAL_GOOGLE_SERVICE_ACCOUNT_FILE` kullanılır. Ek hesaplar kendi öneklerinin değişkenlerini kullanır. Varsayılan hesap `default`, HTTP yolunda hesap ayrı bölüm, CLI'da `--account agency`, MCP araç girdisinde `"account":"agency"`. Google alan adı ve URL-prefix mülkleri ayrı mülk kimlikleridir.

## Bing Webmaster

Gateway, Bing için 33 okuma ve 24 yazma işlemi sunar. Tarama ayarlarını okumak için `bing sites` çıktısındaki mülk adresini aynen kullanarak `site.json` dosyasına `{"siteUrl":"https://example.com/"}` yazın. MCP’de aynı JSON ile `bing_crawl_settings` aracını çağırın. [Bing işlemlerinin tamamı](https://ramazansancar.github.io/webmaster-gateway/tr/providers/bing)

Linux ve macOS

```sh
curl -fsS -G http://127.0.0.1:8787/v1/bing/default/crawl_settings --data-urlencode 'siteUrl=https://example.com/'
pnpm --silent cli bing crawl_settings --file - < site.json
curl -fsS http://127.0.0.1:8787/limits
```

Windows CMD

```bat
curl.exe -fsS -G http://127.0.0.1:8787/v1/bing/default/crawl_settings --data-urlencode "siteUrl=https://example.com/"
pnpm --silent cli bing crawl_settings --file - < site.json
curl.exe -fsS http://127.0.0.1:8787/limits
```

- Sık kullandığınız mülkü okuma ve gönderim işlemleri için `BING_SITE_URL` ile tanımlayabilirsiniz. Site eklerken, doğrularken, kaldırırken veya rol atayıp geri alırken her istekte `siteUrl` vermek gerekir.
- `GET /providers`, tüm işlemleri ve hesap bazında hangilerinin etkin olduğunu gösterir. OpenAPI ve MCP, en az bir yapılandırılmış hesapta etkin olan yazma işlemlerini listeler. Yazma için `ALLOW_WRITES=true` gerekir. URL engelleme dahil `destructive` işaretli işlemler ayrıca `ALLOW_DELETES=true` gerektirir.
- `url_children`, tam sayı olarak `CrawlDateFilter`, `DiscoveredDateFilter`, `DocFlagsFilters` ve `HttpCodeFilters` filtrelerini kabul eder. Varsayılan değerleri sıfırdır. Gateway bunları Bing’e `filterProperties` nesnesi içinde iletir.
- Sahiplik doğrulama ve yetki devri kodları için `sites` ve `site_roles` işlemlerinin HTTP veya CLI çıktısını kullanın. MCP’nin hem metin hem yapılandırılmış çıktısından `AuthenticationCode`, `DnsVerificationCode` ve `DelegatedCode` alanları çıkarılır.
- URL gönderimleri için `submission_quota`, içerik gönderimleri için `content_quota` işlemini kullanın. `submit_content` işleminde HTTP yanıtının tamamını `httpMessage`, varsa ek işaretlemeyi `structuredData` alanında Base64 olarak verin. Çözülmüş toplam boyut en fazla 10 MiB olabilir. HTTP ve CLI, bu işlemde en fazla 16 MiB, olağan isteklerde 4 MiB JSON kabul eder. Büyük girdiler için `--file DOSYA` veya `--file -` kullanın. CLI toplu istekleri de standart girdiden okuyabilir. Bir toplu isteğin toplam sınırı 16 MiB, kodlanmış içerik dışındaki kısmın sınırı 4 MiB’dir.
- Başarılı `fetch_url` çağrısı `recrawl_requested`, URL ve içerik gönderimleri `notification_received` döndürür. Bing’in sonraki tarama ve indeks bilgilerini `url_info` ile okuyabilirsiniz.
- `url_backlinks`, hedef adresi `link` veya `url` alanında kabul eder. Bing okumalarında üst düzey kayıtlardaki zaman damgalarını UTC ISO 8601 biçiminde almak için `"dateFormat":"iso"` gönderin. Windows FILETIME başlangıcını kullanan boş sitemap zaman damgası ve mutlak zamana çevrilemeyen zaman damgaları `null` döner. Takvim tarihleri ve rapor dönemleri kendi tarih değerlerini korur. Varsayılan biçim sağlayıcının döndürdüğü tarih metnini korur.

## HTTP, OpenAPI ve raporlar

- `GET /health` ve `GET /providers` başlangıç noktalarıdır. `GET /openapi.json` her operasyonun gerçek girdi şemasını, yöntemini ve izinlerini verir.
- İşlemler `/v1/{provider}/{account}/{operation}` altında. GET alanları sorgu parametreleri olarak veya tek `input` JSON parametresiyle, POST/DELETE girdileri `application/json` gövdesiyle gönderilir. Analitik ve teknik SEO gibi yapılandırılmış okumalar POST kullanır ve yazma izni gerektirmez.
- Google `analytics`, `queries`, `pages`, `countries`, `devices`, `timeseries`, `url_analytics`, `summary`, `compare` ve `export` sunar. Sayfaları `rowLimit` ve `startRow` ile, toplam çekimi `limit` ile kontrol edin. `compare` eşit uzunlukta önceki dönemi kullanır veya `compareStartDate` ve `compareEndDate` ile ayrı dönem alır.
- Google filtrelerini `dimensionFilterGroups`, `filterLists` veya `filter` kısaltmaları ile verin. Örneğin `["page:contains:/blog/"]`. `brandedClassification`, 21 Şubat 2026 ve sonrası uygun üst düzey mülklerde veri döndürebilir. `webMultimodal` ayrı arama türüdür.
- Yalnız Google'ın üretken yapay zekâ özelliklerindeki performansı okumak için `"scope":"generativeAi"` verin. Varsayılan `overall` bu özellikleri de kapsar. Bu kapsam `web`, `webMultimodal` ve `discover` türlerini ve 18 Mayıs 2026'dan itibaren veriyi destekler. `page`, `country`, `device`, `date` veya `hour` ile gruplayın ya da süzün. `query`, `searchAppearance` veya `brandedClassification` gruplaması ya da süzgeci Google'a istek gitmeden `invalid_analytics` döndürür. Google konum döndürmez. Bu yüzden toplamlarda konum `null` olur, CSV ve Markdown konum sütununu göstermez. `summary` sorgu kırılımını atlar, varsayılan `export` bölümlerinde `query` yer almaz. Satır dönmediğinde `report.missingDataReason` değeri `no_rows_returned_no_generative_ai_impressions` olur. [Google sorgu referansı](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) · [Duyuru](https://developers.google.com/search/blog/2026/12/search-console-api-ai-platforms)
- JSON varsayılan rapor zarfıdır. CSV/Markdown için `format` verin. Tek tablo isteyen HTTP istemcileri `Accept: text/csv` veya `Accept: text/markdown`, CLI istemcileri `--raw` kullanabilir. `export` birden fazla bölüm içerdiğinden JSON zarfı içinde kalır.
- Markdown tabloları tıklama oranını yüzde, tıklama oranı farklarını yüzde puan, konumu iki ondalıkla gösterir. Gruplu tablolarda dönen satırların toplamı ilk veri satırındadır. JSON ve CSV ham sayısal değerleri korur. `truncated`, gateway'in döndürdüğü satırların dışında bir satır daha bulunduğunu gösterir.
- `searchAppearance` tek başına gruplama boyutu olarak kullanılabilir. Diğer boyutlara göre gruplamak için bir arama görünümü değerini filtre olarak verin. [Google Search Analytics rehberi](https://developers.google.com/webmaster-tools/v1/how-tos/all-your-data#getting_search_appearance_data)
- `date` ve `hour` yalnız gruplama boyutudur. Günleri `startDate` ve `endDate` ile seçin. Bu boyutlardan birine filtre verildiğinde Google'a istek gitmeden `invalid_analytics` döner. [Google sorgu referansı](https://developers.google.com/webmaster-tools/v1/searchanalytics/query)
- `queries`, `pages`, `countries`, `devices` ve `timeseries` kendi boyutuna göre gruplar. `summary` ve `export` sabit gruplamalar kullanır. Farklı bir `dimensions` değeri `invalid_analytics` döndürür. Diğer gruplamalar için `analytics` kullanın.
- Google, sitemap yanıtlarındaki `contents[].indexed` alanını kullanımdan kaldırdı. Değer ne olursa olsun dizine eklenen URL sayısını bilinmiyor olarak değerlendirin. Gateway sağlayıcı alanını korur ve `report.missingDataReason` içinde `google_sitemap_indexed_field_deprecated` döndürür. [Google Sitemaps referansı](https://developers.google.com/webmaster-tools/v1/sitemaps)
- Tarih, veri kaynağı, zaman dilimi ve eksiklik nedeni, sağlayıcı bunları sunduğunda rapor zarfında yer alır. Ham CSV/Markdown HTTP yanıtında bulunan bilgiler `X-Report-*` başlıklarında da gelir. Sıralama ve karşılaştırma metrikleri sağlayıcıya özgüdür. Eksik satırlar ve metrikler `null` kalır.

Örnek `analytics.json` dosyası

```json
{
  "siteUrl": "sc-domain:example.com",
  "days": 28,
  "dimensions": ["query", "device"],
  "limit": 100,
  "format": "json"
}
```

```sh
curl -fsS http://127.0.0.1:8787/v1/google/default/analytics \
  -H 'Content-Type: application/json' --data-binary @analytics.json
node dist/src/cli.js google analytics --file analytics.json
```

Windows CMD'de HTTP çağrısı

```bat
curl.exe -fsS http://127.0.0.1:8787/v1/google/default/analytics -H "Content-Type: application/json" --data-binary "@analytics.json"
```

PowerShell alternatifi olarak `Invoke-RestMethod -Method Post -ContentType 'application/json' -InFile analytics.json -Uri 'http://127.0.0.1:8787/v1/google/default/analytics'` kullanın.

## Paralel CLI istekleri

Aynı işlemi ve girdiyi birden çok sağlayıcıya göndermek için sağlayıcı adlarını virgülle ayırın.

```sh
pnpm cli "google,bing,yandex" sites
```

Farklı hesaplar, işlemler veya girdiler için `requests.json` içinde bir JSON dizisi kullanın.

```json
[
  { "provider": "google", "operation": "sites" },
  {
    "provider": "bing",
    "account": "agency",
    "operation": "backlink_counts",
    "input": { "siteUrl": "https://example.com/", "page": 0 }
  },
  { "provider": "seo", "operation": "robots", "input": { "url": "https://example.com/" } }
]
```

```sh
pnpm cli batch --file requests.json
```

Komutlar Windows CMD'de de çalışır. PowerShell'de `pnpm.cmd` kullanın. Yalnızca JSON çıktı almak için komutu `pnpm --silent cli` ile çalıştırın. Küçük istek dizilerini `--input` ile doğrudan verebilirsiniz. Hesap belirtilmezse `default`, girdi belirtilmezse boş bir nesne kullanılır.

İstekler paralel çalışır. JSON çıktısındaki `results` dizisi giriş sırasını korur ve her istek için `ok` ve `status` alanlarını döndürür. CLI tüm sonuçları standart çıktıya yazar. Bir istek hata verirse çıkış kodu `1`, tümü başarılıysa `0` olur. Yazma izinleri ve sağlayıcı kotaları her işlem için geçerlidir.

## MCP kurulumu

**Yerel Node.** `pnpm build` komutunu çalıştırın ve proje düzeyinde `.mcp.json` destekleyen istemcinizde deponun kök dizinini açın. Hazır yapılandırma, `webmaster` stdio sunucusunu bu dizinden başlatır ve projenin `.env` dosyasını yükler. [Proje MCP yapılandırması](.mcp.json)

İstemciniz sunucuyu başka bir dizinden başlatıyorsa aşağıdaki `webmaster` kaydını istemcinin `mcpServers` ayarına ekleyin. İki yolu da kendi kurulumunuzun mutlak yoluna göre değiştirin. Windows’ta `C:/Projects/webmaster-gateway/.env` biçimini kullanabilirsiniz.

```json
{
  "mcpServers": {
    "webmaster": {
      "command": "node",
      "args": ["/home/user/webmaster-gateway/dist/src/mcp-stdio.js"],
      "env": {
        "ENV_FILE": "/home/user/webmaster-gateway/.env"
      }
    }
  }
}
```

**npm paketi.** Aşağıdaki kaydı istemcinizin `mcpServers` ayarına ekleyin ve `ENV_FILE` değerini kendi `.env` dosyanıza yöneltin. Windows'ta `"command": "cmd"` kullanın ve diğer argümanların önüne `"/c", "npx"` ekleyin. `npm install -g webmaster-gateway` sonrasında bunun yerine `"command": "webmaster-gateway"` ve `"args": ["mcp"]` da kullanabilirsiniz. [npm MCP yapılandırması](examples/mcp/npm.json)

```json
{
  "mcpServers": {
    "webmaster": {
      "command": "npx",
      "args": ["-y", "webmaster-gateway", "mcp"],
      "env": {
        "ENV_FILE": "/home/user/webmaster/.env"
      }
    }
  }
}
```

**Docker Compose.** `docker compose up -d --build gateway` ile servisi başlatın. Örnekteki `webmaster-docker` kaydını istemcinizin `mcpServers` ayarına kopyalayın. `/home/user/webmaster-gateway` yerine `compose.yaml` dosyasının bulunduğu dizinin mutlak yolunu yazın. Stdio süreci çalışan kapsayıcının içinde başlar ve oradaki sağlayıcı kimlik bilgilerini kullanır. [Docker MCP yapılandırması](examples/mcp/docker.json)

İlk MCP çağrısı `providers`, ardından `bing_sites`, `google_sites` veya `yandex_sites` olabilir. MCP süreci hesabın yerel kimlik bilgilerini kullanır. MCP taşıması stdio'dur.

## Yazma, kotalar ve uzak HTTP

- `ALLOW_WRITES=true` yazmayı açar. Site veya sitemap kaldırma gibi `/providers` çıktısında `destructive` işaretli işlemler ayrıca `ALLOW_DELETES=true` ister. Bing’de URL, önizleme veya derin bağlantı engelini kaldırmak için yazma izni gerekir. Google’da sitemap değiştirmek için OAuth kapsamı da yazmaya izin vermelidir.
- Google Indexing, desteklenen JSON-LD gördüğü uygun sayfalar için tekli yayın yapar. Silmede `GOOGLE_INDEXING_ELIGIBLE_FILE` ile önceden uygun olduğu kaydedilen URL'yi ve şu anki 404, 410 veya `robots noindex` meta etiketi koşulunu denetler. Dosya anahtarları tam URL, değerleri `JobPosting` veya `BroadcastEvent` olmalı.
- IndexNow, URL değişikliğini paylaşım ağına tek istekte gönderir. HTTP 202 anahtar doğrulaması bekliyor demektir. Yandex görev durumundaki `DONE` taramayı doğrular. Başarılı bildirim veya tarama, indeks durumunu belirlemez.
- Bing URL gönderiminde ve Yandex yeniden taramada işlem öncesi sağlayıcının kalan kotası okunur. Google ve yapılandırılan Naver eşikleri süreç içi sayaçlarla korunur. CLI ve stdio MCP süreçlerinin sayaçları ayrıdır. Birden çok süreç veya replica çalışıyorsa sağlayıcının ortak proje kotasını da izleyin. Belirsiz yazma yanıtları otomatik olarak tekrar gönderilmez.
- Uzak HTTP için `HOST`, `ALLOWED_HOSTS` ve en az 32 görünür ASCII karakterden oluşan ayrı `API_TOKEN` ayarlayın. `API_TLS_CERT_FILE` ve `API_TLS_KEY_FILE` ile doğrudan TLS veya loopback arkasında TLS sonlandıran ters vekil kullanın. İstemciler `Authorization: Bearer …` gönderir. İstemci ve vekil loglarında yetkilendirme başlıklarını maskeleyin.
- Teknik SEO'da `url_check`, izlenen yönlendirmeleri sırasıyla gösterir. `robots` içinde kullanıcı aracısı grupları ve düz kural listesi bulunur. Gateway genel IP adreslerine çözümleme yapar, bağlantıyı doğrulanan adrese sabitler ve her yönlendirme hedefini doğrular.

## Sorun giderme ve doğrulama

| Belirti | Kontrol |
| --- | --- |
| `provider_unavailable` | `/providers` hesabın durumunu ve beklenen izni gösterir. Önekleri, dosya yollarını ve etkinleştirme ayarlarını doğrulayın. |
| `401` | HTTP gateway tokenını kontrol edin. Sağlayıcı tokenı hesabın ortam değişkeninde kalır. |
| `403` | Mülkün tam kimliğini ve sağlayıcı yetkisini kontrol edin. Yazma ve silme için ayrı ayarlar bulunur. |
| Hatada `upstreamStatus` | Sağlayıcının HTTP durumudur. `400` ve `422` girdiyle ilgilidir, `404` sağlayıcıda kaydın bulunmadığını gösterir. `/providers` bağlantı durumunu yalnız sağlayıcı `403`, kimlik doğrulama ve sunucu hataları `upstream_error` yapar. Google `400` yanıtında `upstreamMessage`, kimlik bilgisine benzeyen değerler çıkarılmış Google alan ihlalini taşır. |
| `429` | Varsa `Retry-After` başlığına ve sağlayıcı panelindeki kotaya bakın. |
| `unsafe_target` | Teknik SEO ve anahtar kontrolleri yalnızca genel IP adreslerine çözümlenen standart HTTP(S) portlarına bağlanır. |
| `all predefined address pools have been fully subnetted` | Projenin `.env` dosyasında `GATEWAY_DOCKER_SUBNET` değerini Docker, yerel ağ ve VPN rotalarıyla çakışmayan bir özel alt ağa ayarlayın. Örneğin boşsa `10.254.87.0/24` kullanabilirsiniz. Ardından `docker compose -f compose.yaml up -d --build gateway` komutunu yeniden çalıştırın. |
| `MCP bağlantısı açılmıyor` | Yapı çıktısını, mutlak `ENV_FILE` değerini ve Compose servisinin ayakta olduğunu kontrol edin. İstemci stdio için stdout'u MCP'ye ayırmalı. |

`pnpm test` TypeScript'i derler ve sağlayıcı örnekleri, izinler, kota, SSRF koruması, ayrıştırıcılar, HTTP, CLI ve gerçek stdio akışıyla ilgili testleri çalıştırır. `pnpm audit --audit-level low` kilitli npm paketlerini tarar. Windows CMD'de aynı komutlar çalışır. PowerShell'de `pnpm.cmd` kullanabilirsiniz.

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
