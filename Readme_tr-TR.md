# Webmaster Gateway

[English documentation](README.md)

Kendi siteleriniz için aynı servis üzerinden Webmaster API erişimi. Google Search Console, Bing, Yandex, IndexNow ve onaylı Naver iş ortağı işlemleri TypeScript, Hono, REST, OpenAPI, CLI ve stdio MCP ile sunulur. Google Indexing API ayrı ve kapalı başlar. Teknik SEO kontrolleri sağlayıcı kimliği gerektirmez. Lisans MIT.

[Sağlayıcı matrisi](docs/provider-matrix.md) erişimi, uç başına kotaları, ücret kaynaklarını, bölgesel motorları ve eklenti adaylarını gösterir.

## İlk kurulum

Node.js 22.18 veya üstü ve pnpm 10.34.9 gerekir. En son güvenlik güncellemesini içeren destekli Node.js sürümünü kullanın.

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

### Docker Compose

```sh
docker compose up -d --build
docker compose logs gateway
docker compose exec -T gateway node dist/src/cli.js providers
```

Compose, ana makinede `127.0.0.1:8787` adresine yayın yapar. Ana makine portunu `GATEWAY_HTTP_PORT` ile değiştirebilirsiniz. Compose'un oluşturduğu özel dağıtım ağına sadece güvendiğiniz container'ları bağlayın. Google JSON, sertifika ve hesap eşleme dosyalarını `secrets/` altına koyun. Compose bu klasörü `/app/secrets` altında salt okunur bağlar. `GOOGLE_SERVICE_ACCOUNT_FILE=./secrets/google.json` hem yerel hem container çalışma dizininde çalışır. Linux'ta dosya izinlerini container'daki `node` kullanıcısının okuyabileceği şekilde düzenleyin.

### HTTPS dağıtımı

Ters vekil veya doğrudan Node TLS kurulumu için [HTTPS dağıtım rehberini](docs/https-deployment.md) izleyin. Rehberde Baidu ve Seznam için ayrı bağlantı adımları bulunur.

## Sağlayıcıları bağlama

| Sağlayıcı | Kurulum | İlk okuma |
| --- | --- | --- |
| Google Search Console | Cloud projesinde Search Console API'yi etkinleştirin. Search Console mülküne servis hesabı e-postasını ekleyin ve `GOOGLE_SERVICE_ACCOUNT_FILE` verin. Alternatif olarak kullanıcı OAuth yenileme üçlüsünü veya `GOOGLE_ACCESS_TOKEN` değerini kullanın. `GOOGLE_SITE_URL` isteğe bağlı varsayılan mülk. Sitemap yazma için `GOOGLE_WRITE_SCOPE=true` ve yazmaya yetkili kimlik gerekir. | `pnpm cli google sites` |
| Google Indexing API | Google Cloud'da ayrı Indexing API'yi etkinleştirin, servis hesabını mülk sahibi yapın ve üretimde tahsis edilen kotayı uygulayın. `ENABLE_GOOGLE_INDEXING=true` ve `GOOGLE_INDEXING_SERVICE_ACCOUNT_FILE` veya `GOOGLE_INDEXING_ACCESS_TOKEN` verin. Önceden uygun bir URL'nin geçmişini `metadata` ile okuyabilirsiniz. | `pnpm cli google_indexing metadata --file inspection.json` |
| Bing | Bing Webmaster Tools ayarlarından API anahtarını alıp `BING_API_KEY` olarak verin. Alternatif olarak `BING_ACCESS_TOKEN` ya da Bing'den alınan `BING_CLIENT_ID`, `BING_CLIENT_SECRET` ve `BING_REFRESH_TOKEN` üçlüsünü kullanın. `BING_SITE_URL` isteğe bağlı. | `pnpm cli bing sites` |
| Yandex | Yandex OAuth'ta uygulama açın. Okuma için `webmaster:hostinfo`, yazma için `webmaster:verify` ve doğrulanmış mülk erişimi sağlayın. Erişim tokenını `YANDEX_ACCESS_TOKEN` ile verin. Gateway normalde `/v4/user` üzerinden kullanıcı kimliğini alır. `YANDEX_USER_ID` isteğe bağlıdır. | `pnpm cli yandex sites` |
| IndexNow | `INDEXNOW_HOST` ve `INDEXNOW_KEY` değerlerini verin. Varsayılan anahtar dosyasını hostun HTTPS kök dizininde `<key>.txt` olarak yayınlayın. Farklı konum için `INDEXNOW_KEY_LOCATION` kullanın. Bildirilecek URL'ler bu konumun dizin kapsamı içinde olmalı. | `pnpm cli indexnow verify_key` |
| Naver | Onaylanmış iş ortağı hesabında Sözleşme/API ekranından Bearer token alın. `NAVER_ACCESS_TOKEN`, bildirime yetkili `NAVER_SITE_URL` ve varsa hesabın `NAVER_DAILY_QUOTA` değerini verin. Verify sadece istek gövdesini kontrol eder. | `pnpm cli naver verify --file naver-verify.json` |
| Seznam | Mülkü doğrulayın, panelde API anahtarı oluşturun ve `SEZNAM_SITE_URL` ile `SEZNAM_API_KEY` verin. Site özeti, URL örnekleri, tek URL, indeks geçmişi ve yazma yetkisi olan hesaplarda yeniden tarama sağlanır. | `pnpm cli seznam site` |
| Baidu | Doğrulanmış mülkün standart gönderim panelinden `BAIDU_SITE` ve `BAIDU_TOKEN` değerlerini alın. Standart ve hesapta etkinleştirilmiş hızlı gönderim desteklenir. [Baidu taşıma ayarını](docs/https-deployment.md#baidu-transport) sunucunuzdan doğrulayın. | `pnpm cli baidu quota` |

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

## HTTP, OpenAPI ve raporlar

- `GET /health` ve `GET /providers` başlangıç noktalarıdır. `GET /openapi.json` her operasyonun gerçek girdi şemasını, yöntemini ve izinlerini verir.
- İşlemler `/v1/{provider}/{account}/{operation}` altında. GET alanları sorgu parametreleri olarak veya tek `input` JSON parametresiyle, POST/DELETE girdileri `application/json` gövdesiyle gönderilir. Analitik ve teknik SEO gibi yapılandırılmış okumalar POST kullanır ve yazma izni gerektirmez.
- Google `analytics`, `queries`, `pages`, `countries`, `devices`, `timeseries`, `url_analytics`, `summary`, `compare` ve `export` sunar. Sayfaları `rowLimit` ve `startRow` ile, toplam çekimi `limit` ile kontrol edin. `compare` eşit uzunlukta önceki dönemi kullanır veya `compareStartDate` ve `compareEndDate` ile ayrı dönem alır.
- Google filtrelerini `dimensionFilterGroups`, `filterLists` veya `filter` kısaltmaları ile verin. Örneğin `["page:contains:/blog/"]`. `brandedClassification`, 21 Şubat 2026 ve sonrası uygun üst düzey mülklerde veri döndürebilir. `webMultimodal` ayrı arama türüdür.
- JSON varsayılan rapor zarfıdır. CSV/Markdown için `format` verin. Tek tablo isteyen HTTP istemcileri `Accept: text/csv` veya `Accept: text/markdown`, CLI istemcileri `--raw` kullanabilir. `export` birden fazla bölüm içerdiğinden JSON zarfı içinde kalır.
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

İstemcide stdio sunucusu olarak doğrudan Node çalıştırın. Önce `pnpm build` komutunu çalıştırın. `ENV_FILE` mutlak yol olarak verilebildiğinden istemcinin çalışma dizinine bağlı kalmazsınız.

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

Windows'ta mutlak yol için `C:/Projects/webmaster-gateway` biçimini kullanabilirsiniz. Docker'da çalışan Compose servisine bağlamak için `docker --project-directory /absolute/path/to/webmaster-gateway compose exec -T gateway node dist/src/mcp-stdio.js` komutunu ayırarak istemciye verin.

```json
{
  "mcpServers": {
    "webmaster-docker": {
      "command": "docker",
      "args": [
        "--project-directory",
        "/home/user/webmaster-gateway",
        "compose",
        "exec",
        "-T",
        "gateway",
        "node",
        "dist/src/mcp-stdio.js"
      ]
    }
  }
}
```

İlk MCP çağrısı `providers`, ardından `bing_sites`, `google_sites` veya `yandex_sites` olabilir. MCP süreci hesabın yerel kimlik bilgilerini kullanır. MCP taşıması stdio'dur.

## Yazma, kotalar ve uzak HTTP

- `ALLOW_WRITES=true` yazmayı açar. Silme ve sitemap kaldırma ayrıca `ALLOW_DELETES=true` ister. Google sitemap yazması ayrıca geniş OAuth kapsamına ihtiyaç duyar.
- Google Indexing, desteklenen JSON-LD gördüğü uygun sayfalar için tekli yayın yapar. Silmede `GOOGLE_INDEXING_ELIGIBLE_FILE` ile önceden uygun olduğu kaydedilen URL'yi ve şu anki 404, 410 veya `robots noindex` meta etiketi koşulunu denetler. Dosya anahtarları tam URL, değerleri `JobPosting` veya `BroadcastEvent` olmalı.
- IndexNow, URL değişikliğini paylaşım ağına tek istekte gönderir. HTTP 202 anahtar doğrulaması bekliyor demektir. Yandex görev durumundaki `DONE` taramayı doğrular. Başarılı bildirim veya tarama, indeks durumunu belirlemez.
- Bing URL gönderiminde ve Yandex yeniden taramada işlem öncesi sağlayıcının kalan kotası okunur. Google ve yapılandırılan Naver eşikleri süreç içi sayaçlarla korunur. CLI ve stdio MCP süreçlerinin sayaçları ayrıdır. Birden çok süreç veya replica çalışıyorsa sağlayıcının ortak proje kotasını da izleyin. Belirsiz yazma yanıtları otomatik olarak tekrar gönderilmez.
- Uzak HTTP için `HOST`, `ALLOWED_HOSTS` ve en az 32 görünür ASCII karakterden oluşan ayrı `API_TOKEN` ayarlayın. `API_TLS_CERT_FILE` ve `API_TLS_KEY_FILE` ile doğrudan TLS veya loopback arkasında TLS sonlandıran ters vekil kullanın. İstemciler `Authorization: Bearer …` gönderir. İstemci ve vekil loglarında yetkilendirme başlıklarını maskeleyin.

## Sorun giderme ve doğrulama

| Belirti | Kontrol |
| --- | --- |
| `provider_unavailable` | `/providers` hesabın durumunu ve beklenen izni gösterir. Önekleri, dosya yollarını ve etkinleştirme ayarlarını doğrulayın. |
| `401` | HTTP gateway tokenını kontrol edin. Sağlayıcı tokenı hesabın ortam değişkeninde kalır. |
| `403` | Mülkün tam kimliğini ve sağlayıcı yetkisini kontrol edin. Yazma ve silme için ayrı ayarlar bulunur. |
| `429` | Varsa `Retry-After` başlığına ve sağlayıcı panelindeki kotaya bakın. |
| `unsafe_target` | Teknik SEO ve anahtar kontrolleri yalnızca genel IP adreslerine çözümlenen standart HTTP(S) portlarına bağlanır. |
| Docker adres havuzu dolu | Makinedeki diğer ağlarla çakışmayan bir alt ağ seçip yerel bir Compose override dosyasında `networks.gateway.ipam.config` altında tanımlayın. |
| `MCP bağlantısı açılmıyor` | Yapı çıktısını, mutlak `ENV_FILE` değerini ve Compose servisinin ayakta olduğunu kontrol edin. İstemci stdio için stdout'u MCP'ye ayırmalı. |

`pnpm test` TypeScript'i derler ve sağlayıcı örnekleri, izinler, kota, SSRF koruması, ayrıştırıcılar, HTTP, CLI ve gerçek stdio akışıyla ilgili testleri çalıştırır. `pnpm audit --audit-level low` kilitli npm paketlerini tarar. Windows CMD'de aynı komutlar çalışır. PowerShell'de `pnpm.cmd` kullanabilirsiniz.
