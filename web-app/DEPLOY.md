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

| Network | Public path | Local output |
| --- | --- | --- |
| Testnet | `/xahauname/` | `web-app/release/testnet/xahauname/` |
| Mainnet | `/xahauname-mainnet/` | `web-app/release/mainnet/xahauname-mainnet/` |

Upload each output folder into the server's web root, preserving its name. Serve each `assets/` directory as static files with JavaScript MIME types for `.js`. Keep missing asset requests as HTTP 404. The mainnet command reads the verified public client deployment from `admin/mainnet-client.json` by default. Use `-DeploymentFile` to supply it from another location.

For another hosting path, use `node web-app/scripts/build.mjs --base=/your-path/` and upload the contents of `web-app/dist/` there. Without `--base`, relative assets are used. The app uses hash routes such as `#/find` and `#/name/alice.xah/records`; no SPA catch-all or server rewrite is needed. Legacy `?domain=` registration links remain supported.

The build includes a `docs/` directory containing prerendered HTML, CSS, JavaScript and its search index. Upload the full directory with the app. Configure `index.html` as the directory index so `/docs/` and `/docs/read/` work. No Markdown renderer or Node.js runtime is needed on the server. Docs use the same selected network/deployment settings as the application at build time.

Revalidate Docs HTML, the search index and the unversioned Docs CSS/JavaScript on updates; reserve immutable caching for hashed app assets.

Register that origin/redirect with the Xaman application and permit Xyra popups. Verify provider approval on the actual HTTPS origin. Keep index.html short-lived in cache and hashed assets long-lived.

Do not upload environment files, repository source, dependencies, tests or signing material. No backend signer/database is needed. Metadata JSON/images must be reachable with suitable CORS or through the existing same-origin API. vite preview is a local test server, not production hosting.
