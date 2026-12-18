# Static deployment

Development uses npm run dev and SDK source. Build only when a server release is requested.

```sh
npm ci
npm --prefix web-app run build
```

For an FTP release, run from the repository root in PowerShell:

```powershell
./web-app/scripts/package.ps1 -Network testnet
./web-app/scripts/package.ps1 -Network mainnet
```

| Network | Example public path | Local output |
| --- | --- | --- |
| Testnet | `/xahauname/` | `web-app/release/testnet/` |
| Mainnet | `/xah/` | `web-app/release/mainnet/` |

Both release builds use relative asset paths. Upload the contents of each output to a separate directory of your choice, keeping `index.html`, `assets/` and `docs/` together. Open the directory URL with a trailing slash, or configure the server to redirect to it. Serve `.js` with a JavaScript MIME type and return HTTP 404 for missing assets. The mainnet command reads the verified public client deployment from `admin/mainnet-client.json` by default. Use `-DeploymentFile` to supply it from another location.

The XRPName integration mounts Mainnet at `/xah/` on `https://xrpdomains.xyz`. Application files use relative paths. The shared header, styles and logo load from `/shared/`, `/v3/` and `/logo/` at the origin root. Vite proxies these paths during local development and preview. Update the shared header in XRPName; XahauName loads it at runtime. After deployment, verify the header and home link, the wallet button in the subnav, and the **Xahau Mainnet** label.

For a custom build with a fixed hosting path, use `node web-app/scripts/build.mjs --base=/your-path/` and upload the contents of `web-app/dist/` there. The app uses hash routes such as `#/find` and `#/name/alice.xah/records`, so the server only needs to serve the directory index and static files. Legacy `?domain=` registration links remain supported.

The build includes a `docs/` directory containing prerendered HTML, CSS, JavaScript and its search index. Upload the full directory with the app. Configure `index.html` as the directory index so `/docs/` and `/docs/read/` work. No Markdown renderer or Node.js runtime is needed on the server. Docs use the same selected network/deployment settings as the application at build time.

Integrations can append `#/find?q=satoshi` to the deployed app URL to prefill an availability check. URL-encode the label or full `.xah` name.

If an asset URL has a stale CDN response, build with `-AssetRevision <new-id>` to put bundled assets in a new directory under `assets/`. Upload the new assets before replacing `index.html`.

Revalidate Docs HTML, the search index and the unversioned Docs CSS/JavaScript on updates; reserve immutable caching for hashed app assets.

Register that origin/redirect with the Xaman application and permit Xyra popups. Verify provider approval on the actual HTTPS origin. Keep index.html short-lived in cache and hashed assets long-lived.

Do not upload environment files, repository source, dependencies, tests or signing material. No backend signer/database is needed. Metadata JSON/images must be reachable with suitable CORS or through the existing same-origin API. vite preview is a local test server, not production hosting.
