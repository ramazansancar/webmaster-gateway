# Deploy Webmaster Gateway over HTTPS

[Documentation index](../Readme.md) · [Türkçe](../tr-TR/https-deployment.md)

Use a public DNS name for the gateway and keep its bearer token separate from provider credentials. Node and Docker Compose are available on loopback by default. The gateway and the provider each have their own network connection.

## Docker Compose and a reverse proxy

On the server, create the gateway environment and run Compose. Use `openssl rand -hex 32` to generate the value for `API_TOKEN` and store it in `.env` or your secret manager. Set `ALLOWED_HOSTS` to the public gateway hostname.

```dotenv
ALLOWED_HOSTS=gateway.example.com
# Set API_TOKEN using your secret manager or a private .env file.
```

```sh
cp .env.example .env
# Edit .env before launching.
docker compose up -d --build
```

Point DNS for your gateway hostname to the server. The following Caddy configuration terminates TLS on the server and forwards to Compose's loopback port. Allow inbound TCP 80 and 443 for certificate issuance and HTTPS.

```caddyfile
gateway.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

Validate and reload Caddy using the service manager on your server. Then read the status and provider capabilities.

```sh
curl -fsS https://gateway.example.com/health
curl -fsS -H "Authorization: Bearer $GATEWAY_TOKEN" \
  https://gateway.example.com/providers
```

```bat
curl.exe -fsS https://gateway.example.com/health
curl.exe -fsS -H "Authorization: Bearer %GATEWAY_TOKEN%" https://gateway.example.com/providers
```

Set `GATEWAY_TOKEN` in your client environment. Keep credentials out of proxy access logs and authorization headers out of traces.

## Direct Node TLS

Provide the certificate chain and its private key, then run the gateway with the HTTPS hostname in `ALLOWED_HOSTS`.

```dotenv
HOST=0.0.0.0
PORT=8443
ALLOWED_HOSTS=gateway.example.com
API_TLS_CERT_FILE=./secrets/fullchain.pem
API_TLS_KEY_FILE=./secrets/privkey.pem
# Set API_TOKEN using your secret manager or a private .env file.
```

```sh
pnpm build
pnpm start
curl -fsS https://gateway.example.com:8443/health
```

Restrict inbound access to the required service port. Set file permissions so the Node or container user can read its TLS files. With Compose, port 8787 inside the container is mapped to the configured loopback host port.

## Baidu transport

Use the endpoint and credentials shown in the verified property's `普通收录 → API提交` section. The standard contract posts one URL per line as UTF-8 text with a maximum of 2,000 URLs. [Baidu standard submission guide](https://ziyuan.baidu.com/college/courseinfo?id=267&page=2).

The gateway tries Baidu over HTTPS with normal certificate verification. On December 6, 2026 a credential-free probe of `https://data.zz.baidu.com/urls` failed hostname validation from the development environment. The official HTTP endpoint responded. Verify the transport from your server without attaching a site token.

```sh
curl --head --max-time 15 https://data.zz.baidu.com/urls
```

```bat
curl.exe --head --max-time 15 https://data.zz.baidu.com/urls
```

If the HTTPS host remains unavailable, the dashboard offers manual submission. To use the officially documented HTTP push from the gateway, make the following explicit transport choice. Baidu's site token and the URL payload travel in plaintext on the provider connection in this mode. Client-to-gateway HTTPS remains available.

```dotenv
BAIDU_PUSH_PROTOCOL=http
BAIDU_ALLOW_HTTP=true
```

Set `BAIDU_SITE` exactly as shown in the Baidu panel and provide `BAIDU_TOKEN` privately. Optionally set a process-local rolling `BAIDU_DAILY_QUOTA` from the panel. The endpoint reports `remain` after a submission. The `quota` read exposes the last observed value from the same gateway process. Standard and fast submission have separate configuration and quotas. For fast submission, configure `BAIDU_FAST_TYPE`, `BAIDU_FAST_TOKEN` and `BAIDU_FAST_BATCH_LIMIT` only when the entitled account's current API guide specifies a `type` on the same `/urls` endpoint. [Baidu fast submission help](https://so.baidu.com/m/wiki/help/3325.html).

## Seznam setup

Verify the exact site origin in [Seznam Webmaster](https://reporter.seznam.cz/wm/) and generate its API key in the site's API section. Set `SEZNAM_SITE_URL` and privately set `SEZNAM_API_KEY`. The service uses Seznam's official HTTPS API. HTTP and HTTPS properties can be verified separately. [Site verification help](https://o-seznam.cz/napoveda/vyhledavani/seznam-webmaster/) · [Swagger](https://reporter.seznam.cz/wm-api/swagger.json).

```sh
curl -fsS -H "Authorization: Bearer $GATEWAY_TOKEN" \
  https://gateway.example.com/v1/seznam/default/site
```

```bat
curl.exe -fsS -H "Authorization: Bearer %GATEWAY_TOKEN%" https://gateway.example.com/v1/seznam/default/site
```

Confirm site reads before enabling any writes. Seznam's recrawl endpoint requires write rights. IndexNow remains available for shared change notifications.
