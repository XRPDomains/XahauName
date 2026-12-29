# Publish the XahauName Hook manifests

Network: mainnet. Verified ledger: 28129621. See [verification.json](verification.json) and [coverage.log](coverage.log).

1. Open [the registry namespace](https://xahauwin.com/account/rBSL7ebFGUt6yEMfJjCfu51xKKgR74cnRC#namespaces). Select namespace 843FD169518D98F576681E803EFA541B60437C60B2F4EED2E5A0D17828CCE6D1.
2. Select a Hook tab and match the full hash to the table below. Open the pencil on its card and sign in with your Google or Xaman account.
3. Copy the name, description, README, repository, license and publisher fields from that row’s manifest. Enter namespace seed XAHAU_NAME_V1 and confirm the namespace check.
4. Open the advanced ABI JSON editor and replace its contents with the bare array from the matching ABI file. An empty array is intentional when another handler describes the shared state.
5. Publish and reload. Confirm the selected version, name and decoded rows before moving to the next tab. Review all ten tabs. A previous manifest is tied to its old HookHash.

| Slot (1-based) | Installed HookHash | Metadata | Advanced ABI JSON |
| --- | --- | --- | --- |
| 1 | C166C872BF4D69DEFDB4DAEF9239171F92E480537CF8688632AB71C5AF4CB53C | [issuance manifest](issuance.manifest.json) | [issuance ABI](issuance.abi.json) |
| 2 | 2B4FA652849F93AFCAB2EAD11190A71FBF25A14B34CF2956A4702AD7D4757348 | [set-address manifest](set-address.manifest.json) | [set-address ABI](set-address.abi.json) |
| 3 | 615A7AC38A9A7C940496DEF3F7DF587A3BAF928DCD7FAE646FBCE979204D694C | [authorization manifest](authorization.manifest.json) | [authorization ABI](authorization.abi.json) |
| 4 | CA157C7D0BD4096A7332C58FF80E00F35E5EFC2EC9264DFA1B7ECD99D2EC220E | [set-text manifest](set-text.manifest.json) | [set-text ABI](set-text.abi.json) |
| 5 | 37CDFFF3F5AFDF65860408A57C77006A3D3F2DBFB998AD34D3A4B7BD3791478D | [auction manifest](auction.manifest.json) | [auction ABI](auction.abi.json) |
| 6 | 936ABF7EE71AD4388940544942D0D6A167B625120DFA6C2A7AA2E324CCE64EB3 | [control manifest](control.manifest.json) | [control ABI](control.abi.json) |
| 7 | ABBC3BBD690CD620296A0AA897E30A376E2311ADEF2E684F4BA7E5DE46E6F6F2 | [admin manifest](admin.manifest.json) | [admin ABI](admin.abi.json) |
| 8 | BDC566E489DFFE5A2D6E238A0A64405BE60D4C93B145C5C5212EC10838763D57 | [claim manifest](claim.manifest.json) | [claim ABI](claim.abi.json) |
| 9 | 8FD0180EB951522760209E7CC9D792F13FC49F00DC4E22A10AB94D677814FB21 | [burn manifest](burn.manifest.json) | [burn ABI](burn.abi.json) |
| 10 | 2AD9583242FA6805846A120583775F0DF025DD57469EDB03F4F7E7FCAD1B234E | [profile manifest](profile.manifest.json) | [profile ABI](profile.abi.json) |

Fixtures exercise layouts that were absent from the snapshot. They do not appear as live registry state. Regenerate after an upgrade or a change to hashed keys or variable-length values.

[Upstream publishing guide](https://github.com/XRPLWin/xahau-hooks-abi-skill/blob/9e0eed4830535ed6b288820fb6aa116e0fd9844e/reference/publishing.md)
