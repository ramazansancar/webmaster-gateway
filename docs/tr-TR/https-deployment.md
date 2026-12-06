# Webmaster Gateway’i HTTPS üzerinden yayımlama

[Belge dizini](../Readme.md) · [English](../en/https-deployment.md)

Gateway için genel DNS’te bir alan adı tanımlayın. Gateway’in Bearer tokenını sağlayıcı kimlik bilgilerinden ayrı tutun. Node ve Docker Compose kurulumları varsayılan olarak yalnızca yerel makineden erişime açıktır. İstemciden gateway’e ve gateway’den sağlayıcıya yapılan bağlantıların TLS ayarları ayrıdır.

## Docker Compose ve ters vekil

Sunucuda proje dizinine geçin. `openssl rand -hex 32` ile bir `API_TOKEN` değeri üretip özel `.env` dosyanızda veya gizli bilgi yöneticinizde saklayın. `ALLOWED_HOSTS` değerini gateway’in dışarıdan erişilen alan adına ayarlayın.

```dotenv
ALLOWED_HOSTS=gateway.example.com
# API_TOKEN değerini gizli bilgi yöneticinizde veya özel .env dosyanızda tanımlayın.
```

```sh
cp .env.example .env
# Servisi başlatmadan önce .env dosyasını düzenleyin.
docker compose up -d --build
```

Alan adınızın DNS kaydını sunucuya yönlendirin. Aşağıdaki Caddy yapılandırması TLS bağlantısını sunucuda sonlandırır ve istekleri Compose’un yerel portuna iletir. Sertifika alımı ve HTTPS erişimi için gelen TCP bağlantılarına 80 ve 443 numaralı portlarda izin verin.

```caddyfile
gateway.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

Caddy yapılandırmasını doğrulayın ve sunucunuzun servis yöneticisiyle yeniden yükleyin. İstemci ortamında `GATEWAY_TOKEN` değerini sunucudaki `API_TOKEN` ile eşleştirin. Aşağıdaki komutlarla servisin durumunu ve sağlayıcıların desteklediği işlemleri okuyabilirsiniz.

```sh
curl -fsS https://gateway.example.com/health
curl -fsS -H "Authorization: Bearer $GATEWAY_TOKEN" \
  https://gateway.example.com/providers
```

```bat
curl.exe -fsS https://gateway.example.com/health
curl.exe -fsS -H "Authorization: Bearer %GATEWAY_TOKEN%" https://gateway.example.com/providers
```

Ters vekilin erişim günlüklerinde kimlik bilgilerini, izleme kayıtlarında da yetkilendirme başlıklarını saklamayın.

## Node ile doğrudan TLS

Sertifika zincirini ve özel anahtarını tanımlayın. `ALLOWED_HOSTS` değerine HTTPS üzerinden erişilecek alan adını ekleyip gateway’i başlatın.

```dotenv
HOST=0.0.0.0
PORT=8443
ALLOWED_HOSTS=gateway.example.com
API_TLS_CERT_FILE=./secrets/fullchain.pem
API_TLS_KEY_FILE=./secrets/privkey.pem
# API_TOKEN değerini gizli bilgi yöneticinizde veya özel .env dosyanızda tanımlayın.
```

```sh
pnpm build
pnpm start
curl -fsS https://gateway.example.com:8443/health
```

Gelen bağlantıları gerekli servis portuyla sınırlandırın. TLS dosyalarının izinlerini, Node sürecini veya container’ı çalıştıran kullanıcı dosyaları okuyabilecek şekilde ayarlayın. Compose kurulumunda container’ın 8787 numaralı portu, ana makinenin geri döngü (loopback) adresinde yapılandırdığınız porta eşlenir.

## Baidu bağlantısı

Doğrulanmış mülkün panelinde `普通收录 → API提交` bölümünde gösterilen uç noktayı ve kimlik bilgilerini kullanın. Standart gönderimde her satıra bir URL yazılır. İstek gövdesi UTF-8 metindir ve en çok 2.000 URL içerir. [Baidu standart gönderim kılavuzu](https://ziyuan.baidu.com/college/courseinfo?id=267&page=2)

Gateway, Baidu’ya HTTPS üzerinden bağlanırken sertifikayı doğrular. 6 Aralık 2026’da geliştirme ortamından `https://data.zz.baidu.com/urls` adresine kimlik bilgisi olmadan yapılan denemede sertifikadaki ad, sunucu adıyla eşleşmedi. Resmî HTTP uç noktası yanıt verdi. Sunucunuzdan aşağıdaki komutla HTTPS bağlantısını site tokenı eklemeden kontrol edin.

```sh
curl --head --max-time 15 https://data.zz.baidu.com/urls
```

```bat
curl.exe --head --max-time 15 https://data.zz.baidu.com/urls
```

HTTPS bağlantısı kurulamıyorsa Baidu panelinden elle gönderim yapabilirsiniz. Sağlayıcının belgelediği HTTP gönderimini gateway’de etkinleştirmek için aşağıdaki iki ayarı birlikte kullanın. Bu modda gateway’den Baidu’ya giden site tokenı ve URL listesi ağ üzerinden açık metin olarak iletilir. İstemci ile gateway arasındaki bağlantıda HTTPS kullanılabilir.

```dotenv
BAIDU_PUSH_PROTOCOL=http
BAIDU_ALLOW_HTTP=true
```

`BAIDU_SITE` değerini panelde göründüğü biçimde girin ve `BAIDU_TOKEN` değerini gizli tutun. İsterseniz paneldeki kotayı `BAIDU_DAILY_QUOTA` ile tanımlayabilirsiniz. Gateway bu sınırı çalışan süreçte kayan bir zaman penceresinde uygular. Baidu, gönderimden sonra kalan kotayı `remain` alanında döndürür. `quota` okuması, aynı gateway sürecinin en son gördüğü değeri verir. Standart ve hızlı gönderimin ayarları ve kotaları ayrıdır. `BAIDU_FAST_TYPE`, `BAIDU_FAST_TOKEN` ve `BAIDU_FAST_BATCH_LIMIT` değerlerini yalnızca hızlı gönderime yetkili hesabınızın güncel API kılavuzu aynı `/urls` ucu için bir `type` değeri belirtiyorsa tanımlayın. [Baidu hızlı gönderim yardımı](https://so.baidu.com/m/wiki/help/3325.html)

## Seznam kurulumu

Sitenin adresini protokolüyle birlikte Seznam Webmaster’da doğrulayın. Sitenin API bölümünde bir anahtar üretin. `SEZNAM_SITE_URL` değerini doğrulanmış adrese ayarlayın ve anahtarı `SEZNAM_API_KEY` olarak gizli tutun. Gateway, Seznam’ın resmî HTTPS API’sini kullanır. HTTP ve HTTPS mülkleri ayrı ayrı doğrulanabilir. [Seznam Webmaster](https://reporter.seznam.cz/wm/) · [Site doğrulama yardımı](https://o-seznam.cz/napoveda/vyhledavani/seznam-webmaster/) · [Swagger](https://reporter.seznam.cz/wm-api/swagger.json)

```sh
curl -fsS -H "Authorization: Bearer $GATEWAY_TOKEN" \
  https://gateway.example.com/v1/seznam/default/site
```

```bat
curl.exe -fsS -H "Authorization: Bearer %GATEWAY_TOKEN%" https://gateway.example.com/v1/seznam/default/site
```

Yazmayı etkinleştirmeden önce site bilgisini okuyabildiğinizi doğrulayın. Seznam’ın yeniden tarama ucu yazma yetkisi gerektirir. URL değişikliklerini katılımcı arama motorlarına bildirmek için IndexNow’u da kullanabilirsiniz.
