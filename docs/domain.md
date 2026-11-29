# Custom hostname

The public hostname is `hooklyzer.fariz.tech`. Its DNS record is a CNAME to `hooklyze-domain.pages.dev`. The Pages project accepts the hostname and manages its TLS certificate. A service binding named `HOOKLYZE` sends the request to the `hooklyze` Worker in the same Cloudflare account. The Worker serves both the assets and the API.

## Release

Deploy the application Worker first. The relay calls the current production Worker, so ordinary application releases require no DNS or relay update.

For a fresh account, create the `hooklyze-domain` Pages project with production branch `main` and associate the custom hostname with it. Deploy the relay with `node cloud/domain/deploy.mjs` from the repository root. The script uses `CLOUDFLARE_ACCOUNT_ID` and a `CLOUDFLARE_API_TOKEN` scoped to Pages Edit for the target account. It applies the service binding, sends the ES module through the Pages direct-upload API, and waits for Pages to finish deploying it. The `cf` project-deployment command in version 0.15.0 does not expose the advanced Worker bundle field.

Point the exact `hooklyzer` DNS record at the Pages project on each authoritative DNS provider. Verify that Pages reports the domain as active and that an HTTPS request to the custom hostname returns the same application as the Worker. The registrar delegation can be inspected independently through RDAP.

[Cloudflare Pages custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/) · [Pages advanced mode](https://developers.cloudflare.com/pages/functions/advanced-mode/) · [Service bindings](https://developers.cloudflare.com/pages/functions/bindings/#service-bindings)
