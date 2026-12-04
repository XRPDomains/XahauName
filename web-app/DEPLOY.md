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
| Mainnet | `/xahauname-mainnet/` | `web-app/release/mainnet/` |

Both release builds use relative asset paths. Upload the contents of each output to a separate directory of your choice, keeping `index.html`, `assets/` and `docs/` together. Open the directory URL with a trailing slash, or configure the server to redirect to it. Serve `.js` with a JavaScript MIME type and return HTTP 404 for missing assets. The mainnet command reads the verified public client deployment from `admin/mainnet-client.json` by default. Use `-DeploymentFile` to supply it from another location.

For a custom build with a fixed hosting path, use `node web-app/scripts/build.mjs --base=/your-path/` and upload the contents of `web-app/dist/` there. The app uses hash routes such as `#/find` and `#/name/alice.xah/records`, so the server only needs to serve the directory index and static files. Legacy `?domain=` registration links remain supported.

The build includes a `docs/` directory containing prerendered HTML, CSS, JavaScript and its search index. Upload the full directory with the app. Configure `index.html` as the directory index so `/docs/` and `/docs/read/` work. No Markdown renderer or Node.js runtime is needed on the server. Docs use the same selected network/deployment settings as the application at build time.

Link to a prefilled availability check with `/xahauname-mainnet/#/find?q=satoshi`. Pass a label or a full `.xah` name and URL-encode the value. Opening the link only checks availability.

Revalidate Docs HTML, the search index and the unversioned Docs CSS/JavaScript on updates; reserve immutable caching for hashed app assets.

Register that origin/redirect with the Xaman application and permit Xyra popups. Verify provider approval on the actual HTTPS origin. Keep index.html short-lived in cache and hashed assets long-lived.

Do not upload environment files, repository source, dependencies, tests or signing material. No backend signer/database is needed. Metadata JSON/images must be reachable with suitable CORS or through the existing same-origin API. vite preview is a local test server, not production hosting.
