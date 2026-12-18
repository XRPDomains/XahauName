/* SPDX-License-Identifier: MIT */
#include "auction-state.h"
#include "auction-hook-state.h"
#ifdef XAHAUNAME_AUCTION_RECOVERY_PROBE
#ifdef XAHAUNAME_AUCTION_MINT_RESET_PROBE
static __attribute__((noinline)) int64_t auction_reset_failed_mint(
    const uint8_t *label, int len, const uint8_t *round, const uint8_t *token, uint8_t *session)
{
    uint8_t key[32], value[32], keylet[34], zero[1] = {0};
    const uint8_t tld[] = "xah";
    keylet[0] = 0;
    keylet[1] = 85;
    __builtin_memcpy(keylet + 2, token, 32);
    if (slot_set(keylet, sizeof(keylet), 20) != DOESNT_EXIST ||
        !make_root_key(key, label, len, tld, 3) ||
        state(value, sizeof(value), key, 32) != DOESNT_EXIST)
        rollback(SBUF("auction token or registration exists"), RC_STATE_ERR);
    async_key(key, "ofr", token);
    if (state(value, sizeof(value), key, 32) != DOESNT_EXIST)
        rollback(SBUF("auction offer already prepared"), RC_STATE_ERR);
    async_key(key, "rfd", token);
    if (state(value, sizeof(value), key, 32) != DOESNT_EXIST)
        rollback(SBUF("auction mint refund already prepared"), RC_STATE_ERR);

    if (!clear_pending(token) || !erase_async("mnt", token) ||
        !erase_async("aof", token) || !erase_async("acw", token) ||
        !erase_async("ard", round))
        rollback(SBUF("auction mint reset journal"), RC_STATE_ERR);
    if (!make_token_key(key, label, len, tld, 3) || state_set(zero, 0, key, 32) < 0 ||
        !make_label_of_key(key, token) || state_set(zero, 0, key, 32) < 0 ||
        !xn_auction_name_key(key, label, len))
        rollback(SBUF("auction mint reset identity"), RC_STATE_ERR);
    session[1] = XN_AUCTION_AWAITING_CLAIM;
    if (state_set(session, XN_AUCTION_SESSION_SIZE, key, 32) != XN_AUCTION_SESSION_SIZE)
        rollback(SBUF("auction mint reset session"), RC_STATE_ERR);
    accept(SBUF("auction mint ready to retry"), RC_OK);
}
#endif

static __attribute__((noinline)) int64_t auction_retry_offer(void)
{
    uint8_t label[4], round[32], raw[XN_AUCTION_SESSION_SIZE], key[32], token[32];
    uint8_t sender[20], issuer[20], owner[20], pending[PENDING_LEN], witness[33];
    uint8_t keylet[34], result[1], emitted[32];
    const uint8_t tld[] = "xah";
    int len = parse_lower_field(0, 0, "label", 5, label, sizeof(label));
    if (len < 1 || len > 4 ||
        otxn_param(round, 32, (uint32_t)"round", 5) != 32 || otxn_field(sender, 20, sfAccount) != 20)
        rollback(SBUF("invalid auction retry"), RC_BAD_MEMO);
    if (!xn_auction_name_key(key, label, len))
        rollback(SBUF("auction retry key"), RC_STATE_ERR);
    if (state(raw, sizeof(raw), key, 32) != sizeof(raw) || raw[0] != 1 ||
        raw[1] != XN_AUCTION_MINT_REQUESTED || !id_equal(round, raw + 58) ||
        !equal_key20(sender, raw + 38))
        rollback(SBUF("auction winner or round mismatch"), RC_BAD_MEMO);

    if (!make_token_key(key, label, len, tld, 3) ||
        state(token, sizeof(token), key, 32) != sizeof(token))
        rollback(SBUF("auction retry token unavailable"), RC_STATE_ERR);
    async_key(key, "acw", token);
    if (state(witness, sizeof(witness), key, 32) != sizeof(witness) || witness[0] != 0 ||
        !id_equal(round, witness + 1))
        rollback(SBUF("auction retry witness mismatch"), RC_STATE_ERR);
    make_pending_key(key, token);
    if (state(pending, sizeof(pending), key, 32) != sizeof(pending) || !equal_key20(pending, sender))
        rollback(SBUF("auction retry pending mismatch"), RC_STATE_ERR);
    async_key(key, "aof", token);
    if (state(result, 1, key, 32) != 1)
        rollback(SBUF("no failed auction offer"), RC_BAD_MEMO);
#ifdef XAHAUNAME_AUCTION_MINT_RESET_PROBE
    if (result[0] == 1 && (pending[28] & 0x80) == 0)
        return auction_reset_failed_mint(label, len, round, token, raw);
#endif
    if (result[0] != 2 || (pending[28] & 0x80) == 0)
        rollback(SBUF("no failed auction offer"), RC_BAD_MEMO);

    keylet[0] = 0;
    keylet[1] = 85;
    __builtin_memcpy(keylet + 2, token, sizeof(token));
    if (hook_account(issuer, 20) != 20 || slot_set(keylet, sizeof(keylet), 20) != 20 ||
        tx_slot_field(20, sfOwner, owner, 20) != 20 || !equal_key20(owner, issuer) ||
        tx_slot_field(20, sfIssuer, owner, 20) != 20 || !equal_key20(owner, issuer) ||
        slot_subfield(20, sfAmount, 21) != DOESNT_EXIST)
        rollback(SBUF("auction token is not available for retry"), RC_STATE_ERR);
    if (emit_stage(ttURITOKEN_CREATE_SELL_OFFER, 0, 0, token, sender, 0, emitted, 1000000) != RC_OK ||
        state_set(result, 0, key, 32) < 0)
        rollback(SBUF("auction retry emission failed"), RC_EMIT_FAIL);
    async_key(key, "ofr", token);
    if (state_set(emitted, sizeof(emitted), key, 32) != sizeof(emitted))
        rollback(SBUF("auction retry offer journal"), RC_STATE_ERR);
    async_key(key, "aor", emitted);
    if (state_set(token, sizeof(token), key, 32) != sizeof(token))
        rollback(SBUF("auction retry callback journal"), RC_STATE_ERR);
    accept(SBUF("auction offer retry queued"), RC_OK);
}

static __attribute__((noinline)) void auction_offer_callback(uint32_t reason, const uint8_t *actual)
{
    uint8_t journal[32], token[32], key[32], expected[32], type[2], result[1] = {2};
    async_key(journal, "aor", actual);
    int64_t size = state(token, sizeof(token), journal, 32);
    if (size == DOESNT_EXIST)
        return;
    if (size != sizeof(token))
        accept(SBUF("invalid auction offer journal"), RC_STATE_ERR);
    int64_t tx = otxn_slot(1);
    async_key(key, "ofr", token);
    if (state(expected, sizeof(expected), key, 32) != sizeof(expected) ||
        !id_equal(expected, actual) || tx < 0 ||
        tx_slot_field(tx, sfTransactionType, type, 2) != 2 ||
        type[0] != 0 || type[1] != ttURITOKEN_CREATE_SELL_OFFER ||
        tx_slot_field(tx, sfURITokenID, expected, 32) != 32 || !id_equal(expected, token))
        accept(SBUF("auction retry callback mismatch"), RC_STATE_ERR);
    int success = reason == 1 ? 0 : execution_success();
    if (success < 0) accept(SBUF("auction retry outcome unknown"), RC_STATE_ERR);
    if (!success) {
        async_key(key, "aof", token);
        if (state_set(result, 1, key, 32) != 1)
            rollback(SBUF("auction retry recovery marker write"), RC_STATE_ERR);
    }
    if (state_set(result, 0, journal, 32) < 0)
        rollback(SBUF("auction retry journal cleanup"), RC_STATE_ERR);
    if (success) accept(SBUF("auction retry offer ready"), RC_OK);
    accept(SBUF("auction retry failed; retry permitted"), RC_OK);
}
#endif

