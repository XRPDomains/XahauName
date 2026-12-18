/* SPDX-License-Identifier: MIT */
#include "auction-state.h"
#include "auction-hook-state.h"

#ifdef XAHAUNAME_AUCTION_PROCEEDS_PROBE
__attribute__((noinline))
#endif
static int64_t auction_settle_claim(void)
{
    uint8_t label[4], round[32], session_key[32], raw[XN_AUCTION_SESSION_SIZE];
    uint8_t key[32], witness[33], token[32], totals[XN_AUCTION_BALANCES_SIZE];
    int llen = parse_lower_field(0, 0, "label", 5, label, sizeof(label));
    if (llen < 1 || llen > 4)
        rollback(SBUF("invalid auction name"), RC_BAD_MEMO);
    if (!xn_auction_name_key(session_key, label, llen))
        rollback(SBUF("auction session key"), RC_STATE_ERR);
    const int64_t round_size = otxn_param(round, sizeof(round), (uint32_t)"round", 5);
    const int64_t state_size = state(raw, sizeof(raw), session_key, 32);
    if ((round_size != sizeof(round)) | (state_size != sizeof(raw)))
        rollback(SBUF("auction round changed"), RC_BAD_MEMO);
    if ((raw[0] != 1) | !id_equal(raw + 58, round))
        rollback(SBUF("auction round changed"), RC_BAD_MEMO);
    if (raw[1] != XN_AUCTION_MINT_REQUESTED)
        rollback(SBUF("auction has no outstanding award"), RC_BAD_MEMO);
    async_key(key, "ard", round);
    if (state(token, sizeof(token), key, 32) != sizeof(token))
        rollback(SBUF("auction award not recorded"), RC_DOMAIN_NOT_REG);
    async_key(key, "acw", token);
    if (state(witness, sizeof(witness), key, 32) != sizeof(witness) || witness[0] != 1 ||
        !id_equal(witness + 1, round))
        rollback(SBUF("auction claim not recorded"), RC_DOMAIN_NOT_REG);
    const uint8_t totals_prefix[6] = {'x', 'n', 'a', 'u', 'c', 2};
    if (util_sha512h(key, 32, totals_prefix, sizeof(totals_prefix)) != 32)
        rollback(SBUF("auction totals key"), RC_STATE_ERR);
    if (state(totals, sizeof(totals), key, 32) != sizeof(totals))
        rollback(SBUF("auction balances"), RC_STATE_ERR);
    const uint64_t amount = xn_auction_read_u64(raw + 18);
    const uint64_t held = xn_auction_read_u64(totals), revenue = xn_auction_read_u64(totals + 16);
    if ((!amount) | (held < amount) | !xn_auction_can_credit(revenue, amount))
        rollback(SBUF("auction revenue settlement"), RC_STATE_ERR);
    xn_auction_write_u64(totals, held - amount);
    xn_auction_write_u64(totals + 16, revenue + amount);
    raw[1] = XN_AUCTION_CLAIMED;
    if (state_set(totals, sizeof(totals), key, 32) != sizeof(totals) ||
        state_set(raw, sizeof(raw), session_key, 32) != sizeof(raw))
        rollback(SBUF("auction balances write"), RC_STATE_ERR);
    accept(SBUF("auction proceeds settled"), RC_OK);
}
