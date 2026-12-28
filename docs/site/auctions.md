# Auction schedules and registration locks

## Mainnet deployment

Mainnet ledger **28112365** validated the upgrade to issuance, auction and control. The deployment table lists the ten installed Hook hashes. The upgrade installed the scheduling and registration controls. Campaign dates and lock settings are separate treasury transactions. [View the upgrade transaction](https://explorer.xahau.network/tx/5EE96B749A3D32E9DAB36C7ACCA7E769B4EA6ACBE48B3A1B01CF3AF58434F29C).

## Stage a short-name release

1. Connect the registry treasury wallet and open **Admin → Registration**. Lock direct registration for the short .xah lengths you want to hold. To reserve all four lengths for staged auctions, select 1, 2, 3 and 4. Review and sign this change first.
2. Under **Auction policy**, enable 4-character and 3-character names. Set the earlier start and end for 4 characters and the later pair for 3 characters. Enter local dates and times, opening prices and round terms. Leave 1 and 2 characters disabled to hold them for a future release.
3. Review the dates for each length and sign the policy. Admin reads the stored policy back from the ledger. Names of 5 or more characters continue through **Find a name** when registration is open and their ending is enabled.

The registration lock and the auction length selection are independent controls. Enabling a length for auction also prevents direct registration for that length, even outside its window. Disabling auctions for a length leaves direct registration available unless a registration lock or another registry rule applies.

## What a deadline means

The first valid bid opens a round for one available name. The Hook uses ledger time. A new round may start exactly at its opening time and must start before its closing time. Gaps between windows are allowed. A round started before its window closed keeps its own deadline, minimum raise and extension rules. Changing the campaign does not cancel that round.

After the round ends, the winner can use **Claim name** to finalize the award and then accept the incoming URIToken offer. These are two wallet approvals. A third party can still close a round separately. Outbid participants can withdraw their refund credit from Auctions.

## SDK integration

Use the Mainnet deployment preset that matches the installed hashes. Check `client.auction.supportsLengthSchedules`, `client.auction.supportsFinalize` and `client.registrar.supportsRegistrationLocks` for the selected deployment.

- `client.auction.policy()` reads the campaign. Its optional `windows` array contains four pairs of `opensAt` and `closesAt` in length order, as decimal strings in seconds since the Xahau epoch. A legacy policy without this array uses the shared interval.
- `client.auction.inspect('abcd.xah')` returns the round and the effective policy for the name. For an enabled length its effective dates are the dates to check before a first bid.
- `client.auction.configure(policy)` updates the shared bidding terms and schedules together. The outer interval must contain every enabled window. Once separate windows are stored, subsequent updates must include them.
- `client.registrar.registrationLockMask()` reads the direct-registration locks. The treasury can call `client.registrar.setRegistrationLocks(mask)`. Bits 0–3 represent lengths 1–4. For example, mask 3 locks lengths 1 and 2, and mask 15 locks all four.
