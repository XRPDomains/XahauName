# XahauName protocol specification

This specification describes native wire marker 2. Select the treasury, namespace and Hook hashes for the target deployment. Xahau Mainnet uses NetworkID 21337 and Testnet uses 21338. Integers are unsigned big-endian unless stated otherwise. Amounts use drops (1 XAH = 1,000,000 drops).

See [Network & deployment](site/deployment.md) for the deployment identifiers and explorer links. `NetworkID` identifies the Xahau network. The treasury identifies the account hosting the chain, the namespace identifies its shared HookState, and each `HookHash` identifies the code installed at a specific slot.

## 1. Identity and authority

Canonical top-level names are `<label>.<tld>`. Labels contain 1..57 lowercase ASCII letters, digits or internal hyphens, with alphanumeric endpoints. TLDs contain 2..8 lowercase ASCII letters or digits. Unicode normalization, expiry, renewal and leasing are outside this version. Friendly SDK/UI input may remove whitespace and add `.xah`; hook inputs are lowercased before validation. Reserved labels are xahau, treasury, admin, root and www. Default TLDs are xah/xahau unless explicitly disabled.

The hook account is the treasury and URIToken issuer. Its owner controls upgrades, administrative registration/reset, pricing, TLDs, issuance pause and URIBase. Delegated roles and owner profile locking are unsupported. The legacy lock bit has no effect. Only the native URIToken Owner may burn through this installed hook chain, including when the issuer submits the transaction. Tokens retain `tfBurnable=1` so the issuer can strongly validate Buy/Remit; the strong burn handler overrides its native issuer-burn permission. This restriction depends on the installed chain: the treasury's upgrade authority could remove it. It is not an immutable ledger-level revocation of issuer-burn permission.

Domain authorization checks both root owner and native URIToken owner. Metadata, arbitrary texts and third-party tokens cannot establish ownership. All ten handlers share one namespace. Strong execution can reject the originating transaction and roll back its provisional hook writes. Weak executions run after native application and cannot undo that native transaction; see the failure boundary below.

### One-level child name NFTs

Canonical form is **child.parent.tld**. For SDK calls and state keys the wire label is `child.parent` and the TLD is a separate field. The SDK validates both label components and limits the combined label, including the dot, to 57 ASCII bytes. A child cannot mint a further level.

The non-treasury parent owner calls `registrar.mintSubname(parent, child, expectedPriceDrops?)`. Operation 21 is a native Payment to the registry. Authorization verifies the parent’s native token ownership. Pricing uses the byte length of the combined label (tiers 1–9 and 10+). Read `registrar.getPriceForDomain(fullChildName)` for a price in drops. The SDK rereads pricing before submission and rejects a stale optional expected price. This argument is a client-side comparison; the Hook checks the payment against the ledger price.

A successful mint request returns pending. Issuance mints a separate registry URIToken and creates a zero-price offer for the recipient (the caller in the SDK flow). Once status is `awaitingClaim`, the recipient signs `registrar.claimIncoming(fullChildName)`. The accepted child has its own root, token identity, owner and records. Transfers use the child token; parent ownership authorizes creation and does not grant continuing ownership of a transferred child.

**Discovery and listing.** The account portfolio enumerates verified tokens held by that wallet. A claimed child with matching native and root ownership appears under its full name. To show only that wallet’s children of a specific parent, compare the immediate parent of each canonical name. A complete parent-wide list across wallets requires an external inventory or index that verifies child token mappings and handles transfers and burns.

Operation 19 manages legacy child-to-address mappings. `resolver.listSubnames(parent)` reads those rows and returns full names and destination addresses. Minting operation 21 does not populate this list. The four-slot and ten-character limits belong to the mapping format.

**SDK compatibility.** Updated SDK source accepts one child level in friendly input and excludes dotted labels, including `a.b.xah`, from auction inspection. Published version 0.4.5 still rejects child names in the friendly normalizer and can reject short child quotes. Its registrar price read works for those names. A quote or available status alone does not establish parent authority.

## 2. Chain and transport

Mainnet execution order at ledger 28112365 is issuance, set-address, authorization, set-text, auction, control, admin, claim, burn and profile. The shared text handler implements both write and clear. Legacy deployments use a separate clear-text handler in the auction slot. Separate handlers satisfy the native size, instruction and 32-block budgets. Helpers inline within each artifact because the pinned cleaner removes internal functions.

Requests use native HookParameters. JSON hex wraps parameter names and values; values described below are decoded bytes. Include `xn_v=02`, `op=<one byte>`. Issuance uses Payment to treasury; ordinary changes use Invoke to treasury. Bare payments pass through. Validated purchase success means mint queued, not recipient ownership.

| Opcode | Operation | Parameters beyond marker/op | Authority |
| --- | --- | --- | --- |
| 0 | noop | none | any |
| 1 | register | label, tld, optional recipient | treasury |
| 2 | buy | label, tld, optional recipient | any; sufficient native payment |
| 3 | setPrimary | label, tld, flag00/01 | owner |
| 4 | setAddr | label, tld, coinType4, addr ASCII hex | owner |
| 5 | clearAddr | label, tld, coinType | owner |
| 6 | setText | label, tld, key/value OR profile batch | owner |
| 7 | clearText | label, tld, key | owner |
| 8 | reserved | owner lock retired; rejects4 | none |
| 9 | reset | label, tld | owner or treasury |
| 10 | setPricing | prices80 | treasury |
| 11/12 | addTld/removeTld | tld | treasury |
| 13/14 | pause/unpause | none | treasury |
| 15 | reserved | unsupported | none |
| 16 | setURIBase | uri_base | treasury |
| 17 | reconcile | canonical label, tld, token32 | permissionless; native ledger and journal determine the result |
| 18 | setRevenueDestination | optional revenue_to raw AccountID20, Invoke only | treasury |
| 19 | setSubname | parent label, tld, child, flag, optional addr | parent owner; legacy address mapping |
| 21 | mintSubname | dotted label, tld; native Payment | parent owner; separate child token and claim offer |

Recipient is40 ASCII hex characters for AccountID20. CoinType is transported as uint32 but limited to0..65535 by the current index. Addresses decode to1..128 bytes. Text keys normalize to lowercase, with1..40 ASCII letters, digits, dot, underscore or hyphen. Values contain 1..128 bytes. The hook enforces bounds and authorization; typed SDK helpers add UTF-8/field semantics.

Partial Payments and issued currencies are rejected for issuance. Overpayment is currently accepted and retained on a successful purchase; there is no automatic change refund. The SDK submits the current quoted amount exactly. Ten uint64 prices cover lengths 1..9 and 10+. Missing pricing rejects purchase. Disabled built-in TLDs have explicit tombstones. Pause affects issuance. Current testnet prices are in the deployment guide.

Revenue destination configuration stores a raw 20-byte AccountID under `H(_revenue_destination)`. An absent field in opcode 18 removes the configuration. The zero AccountID and treasury itself are rejected. The default is unset, with payments retained by treasury. This configuration changes no payment routing until the revenue settlement implementation is enabled.

## 3. Mint, callback and claim

The treasury sets HTTPS URIBase (up to120 ASCII bytes), trailing slash, without credentials, port, query or fragment. Current policy: `https://xrpdomains.xyz/api/nftdomains/metadata/`. The hook appends canonical domain. Buyers cannot pass arbitrary URI. Maximum token URI is186 bytes. A base change affects future mints only.

TokenID = SHA512Half(`0x0055 || issuerAccountID20 || exactURIBytes`). The forward domain-to-token mapping is stored explicitly; do not recompute old IDs using the latest URIBase. Legacy bare-domain URIs remain readable. Native URI is immutable; an HTTPS response is not.

Issuance reserves identity, writes reverse-name and pending data and emits one URITokenMint. Its successful callback emits a restricted zero-price URITokenCreateSellOffer. Dependent stages are sequential. Root ownership finalizes only when the recipient signs URITokenBuy. A UI may request the claim signature immediately when the offer validates, or allow later Claim.

Callbacks correlate emitted transaction ID with a stored stage hash. Callback reason is not an engine result: transaction/metadata slots provide outcome. Missing outcome stays unresolved. Repeated/unknown callbacks cannot promote ownership. Failed mint/offer queues a correlated refund; pending is cleared after confirmed refund success. A minted token remains reserved if settlement needs recovery. Failed refunds and zero-value administrative issuance failures need operator recovery; opcode 17 does not settle failed mint/refund or administrative issuance obligations.

Issuance may emit Payment0, Mint45 and CreateSellOffer48. On auction-enabled Mainnet the auction handler can also emit refund payments. HookCanEmit uses active-low bits except SetHook22, which is active-high and disabled here. Deployment validates effective installed overrides, not just definitions.

## 4. Transfer, burn and reset

Transfer uses a recipient-restricted zero-price offer and URITokenBuy. Records stay with the sender until claim. Claim clears all indexed addresses, standard/custom texts, custom-key name slots, website content and old primary before setting the new owner. Native Remit of recognized domain tokens rejects 65 to prevent bypass. Paid marketplace settlement APIs are outside this release.

Burn removes root, identity/reverse mappings and records. Before native application, the strong burn handler reads the exact URIToken keylet and requires transaction Account to equal native Owner; mismatch rejects12, unreadable ownership rejects20 and missing fields reject3. Root ownership is not sufficient authorization. The treasury may burn an unclaimed token only while it is its native Owner. Successful owner burns notify the issuer weakly after deletion, so cleanup does not require the deleted object to remain readable. Reset clears records/primary but retains ownership. The bounded index includes custom keys. Strong record updates roll back on failed writes. Claim/transfer/burn finalization runs weakly: a failed weak hook can leave native token state applied while domain finalization fails. Do not treat its rollback as native-transaction reversal. The SDK rejects inconsistent identity and reports recoveryRequired. The recovery extension writes a durable journal before weak cleanup; an explicit strong Invoke resumes cleanup against native ledger ownership/existence. Native fault-injection validation remains a production gate. Clearing an older domain cannot remove a newer primary selection.

## 5. State

H(s) is SHA512Half of exact bytes without a terminator. Keys are namespace-scoped.

| Key | Value |
| --- | --- |
| H(domain + :root) |32 bytes: owner 20, flags 1, mintedAt uint64 at 21, padding |
| H(domain + :token) | tokenID32 |
| rcv: + rootKey[0:28] | journal v1: version1, hadRoot1, full tokenID32, original root32, nameLength1, canonical name (up to66); total67+nameLength |
| H(domain + :addr: + decimal coinType) | binary address1..128 |
| H(domain + :text: + textKey) | text bytes1..128 |
| H(domain + :records) |124-byte index |
| H(primary_of: + AccountID20) | root key32 |
| uri: + tokenID[0:28] | canonical domain bytes |
| lof: + tokenID[0:28] | canonical domain |
| pending: + tokenID[0:24] |32 bytes: recipient 20, payment 8, stage flags 1, padding |
| stage + colon + tokenID[0:28] | emitted transaction hash32; mnt/ofr/rfd |
| H(_pricing_v1) |01 + ten uint64 prices =81 bytes |
| H(_paused) | one-byte flag |
| H(_tld: + tld) | enabled/disabled marker |
| H(_uri_base_v1) | ASCII URIBase |

Index version 1: byte 0 version; bytes1..2 address count; byte 3 text count; bytes4..33 fifteen uint16 coin IDs; bytes34..123 fifteen six-byte text descriptors. Standard descriptors have stable tags and key length/prefix. Custom tag 255 references a named slot containing full text state key32 and original key bytes. Earlier unnamed slots remain deletable but cannot always be named by readers; SDK textKeysComplete reports this.

Tags0..14 retain their original meanings. Tags15..17 add display/mail/phone. An older deployment with custom descriptors using these names needs explicit migration before upgrade; the deployment preflight refuses such collisions. None existed for this testnet upgrade.

Reverse/pending keys truncate token IDs to fit32-byte state keys. Canonical full-ID mappings plus native issuer/owner checks are required. This release retains these legacy auxiliary layouts; it has not established a separate collision proof for every such key. Exact encodings are implemented by common.h and SDK utilities.

## 6. Atomic profile batch

Opcode 6 accepts `profile = version:uint8 || setMask:uint16 || clearMask:uint16`, a five-byte header. SDK emits version 2. Bits reference p0..p9 parameters. Clear bits have no value. Masks must be disjoint, nonempty and limited to ten bits. Extra p-values and mixed key/value mode reject. Unchanged SDK patches return null without signing.

Version 2 order: avatar, description, display, email, keywords, mail, notice, location, phone, url. Legacy version 1 order: name, description, avatar, url, email, location, com.twitter, com.github, org.telegram, com.discord. Both count toward the same fifteen-text limit. One Invoke and one signature apply all changes; invalid input, exhausted capacity or failed writes roll back everything.

## 7. Resolution and interoperability

[XNIP standards](standards/README.md) define application-facing names, texts/content, addresses, primary and avatars. These are bounded adaptations of ENS concepts, not ENS contracts/ABI implementations. High-bit ENSIP-11 EVM coin IDs, arbitrary-chain reverse registrations, Unicode names, wildcards and DNS delegation are unsupported.

getPrimaryName returns an owned configured primary. getVerifiedPrimaryName and read.getName verify the account's primary reverse mapping, root primary flag and native token ownership at one validated ledger. No receiving address record is required; missing, tagged or different XAH/XRP records do not change primary identity. Receiving records remain explicit payment destinations and are never inferred from primary selection. Arbitrary text primary values have no authority.

The contenthash text key stores canonical ipfs://CID root URI. SDK optionally converts to/from the IPFS subset of ENSIP-7 binary bytes. No separate binary contenthash state exists. Typed SDK/UI validates rich formats; generic setText remains bounded raw storage.

## 8. Limits and migration

Per domain: fifteen addresses and fifteen total texts, with values at most 128 bytes. Profile Globals use ordinary slots. Storage uses treasury ledger reserves and a shared namespace. Object growth, pagination and indexer operations require capacity planning. listOwnedDomains follows native account objects and mappings; some legacy reverse lookups require namespace pagination. Million-domain storage/throughput has not been demonstrated.

No delegated roles, owner profile locks, renewal, recursive subname minting, arbitrary-operation batch or public recovery service is promised. Upgrade authority and external metadata availability are separate trust considerations. Upgrades preserve namespace state and verify installed code before updating SDK configuration.

## 9. Return codes

| Codes | Meaning |
| --- | --- |
| 0 | accepted; inspect return string and stage |
| 1..4 | transaction/transport/argument/operation rejection |
| 10/11/12 | invalid name / missing domain / unauthorized owner |
| 20 | state/key/write failure |
| 31/33/36 | reserved domain / disabled TLD / invalid TLD |
| 40/41 | unauthorized admin / invalid admin argument |
| 50/51/52 | underpayment / missing pricing / paused issuance |
| 53/54/55 | nonnative amount / partial payment / already pending |
| 57..59 | amount overflow / price count / malformed hex |
| 60/61/62 | emission failure / unknown callback / records full |
| 63/64/65 | URIBase missing / custom buyer URI / unsupported Remit |

Code0 alone is insufficient evidence that the intended operation ran. SDK receipts require validated tesSUCCESS, treasury account, expected handler hash and operation return string. Unknown submission outcomes retain their hash and must be queried before retrying.

## Assurance status

[Open findings](review/FINDINGS.md) distinguish proven strong-operation rollback, modeled weak failure detection and still-required native ledger fault tests. Do not infer complete failure recovery from passing WASM probes.

## 10. Lifecycle reconciliation (testnet)

`reconcile` is an Invoke to the treasury. The `token` parameter is raw32 bytes, not ASCII hex. Labels/TLDs must already be canonical. The claim handler reads the exact token keylet: only DOESNT_EXIST proves absence; other slot errors reject. A present token must have this treasury as issuer, and its native Owner supplies the repaired owner. Caller identity cannot choose the new owner.

Before weak writes, lifecycle processing validates custom slots and persists a journal binding full token ID, original root and canonical name. The journal survives partial failure; it blocks profile changes and re-registration. It is deleted last. Recovery preserves the original owner for primary cleanup even if root was already updated, tolerates custom slots already deleted after their value, and clears all indexed records. Initial claims clear pending/mint/offer tracking only after proving the original claim; refund obligations are never discarded. Burn with an unclaimed registration remains an operator/refund case.

A strong recovery Invoke is atomic under the native strong-hook transaction sandbox. Retry this Invoke after checking status; never replay the native purchase/burn merely to repair state. Repeated completed burn calls are no-ops only when identity, index and registration tracking are absent. A journal-free already-consistent live owner is not permissionlessly reset. Pre-journal historical corruption with missing identity/custom-slot evidence needs an operator snapshot; the new command cannot reconstruct unknown hashed keys.

SDK and indexer quarantine journals and root/pending/refund/async contradictions. Indexer quarantine can clear only on a validated known-handler reconciliation receipt plus verified committed final state and cleanup. Return strings alone cannot establish completion. See [recovery evidence and remaining native gate](review/RECOVERY-AND-CLIENT-FIXES.md).

## Short-name auctions

See [auction schedules and registration locks](site/auctions.md) for the Mainnet deployment, staged release procedure, deadline rules and SDK methods.
