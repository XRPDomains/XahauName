#include "../common.h"
#include "../auction-config.h"

#ifdef XAHAUNAME_AUCTION_BID_PROBE
#include "../auction-state.h"
#include "../auction-hook-state.h"

static int auction_read_lower(const char *field, int field_len, uint8_t *out,
    int capacity, uint32_t guard_id)
{
    int count = parse_str_field(0, 0, field, field_len, out, capacity);
    for (int i = 0; _g(guard_id, capacity + 1), i < count; ++i)
        if (out[i] >= 'A' && out[i] <= 'Z') out[i] += 32;
    return count;
}

static void auction_key_impl(uint8_t *key, uint8_t kind, const uint8_t *suffix, unsigned length, uint32_t guard_id)
{
    uint8_t input[26] = {'x', 'n', 'a', 'u', 'c', kind};
    for (unsigned i = 0; _g(guard_id, 21), i < length; ++i)
        input[6 + i] = suffix[i];
    if (util_sha512h(key, 32, input, 6 + length) != 32)
        rollback(SBUF("auction key"), RC_STATE_ERR);
}

#define auction_key(key, kind, suffix, length) auction_key_impl(key, kind, suffix, length, 0xA0900000U + __LINE__)

static int64_t auction_bid(void)
{
    uint8_t label[4], sender[20], issuer[20], dest[20], flags[4], marker[1];
    const uint8_t tld[] = "xah";
    int llen = auction_read_lower("label", 5, label, sizeof(label), 0xA110);
    if (llen < 1 || llen > 4 || label[0] == '-' || label[llen - 1] == '-' ||
        !tld_in_list(tld, 3) ||
        otxn_field(sender, 20, sfAccount) != 20 || hook_account(issuer, 20) != 20 ||
        otxn_field(dest, 20, sfDestination) != 20 || !equal_key20(dest, issuer) ||
        equal_key20(sender, issuer) ||
        otxn_param(marker, 1, (uint32_t)"xn_v", 4) != DOESNT_EXIST)
        rollback(SBUF("invalid auction bid"), RC_BAD_MEMO);
    for (int i = 0; GUARD(5), i < llen; ++i)
        if (!is_allowed_label_char(label[i]))
            rollback(SBUF("invalid auction label"), RC_BAD_MEMO);

    int valid = 0;
    uint64_t amount = read_payment_amount_drops(&valid);
    if (!valid || !amount || amount > XN_AUCTION_MAX_DROPS)
        rollback(SBUF("native XAH required"), RC_IOU_REJECTED);
    if ((otxn_field(flags, 4, sfFlags) == 4 && (flags[1] & 2)) ||
        otxn_field(marker, 1, sfPaths) != DOESNT_EXIST ||
        otxn_field(marker, 1, sfSendMax) != DOESNT_EXIST ||
        otxn_field(marker, 1, sfDeliverMin) != DOESNT_EXIST)
        rollback(SBUF("partial payment"), RC_PARTIAL_PAYMENT);

    uint8_t session_key[32], totals_key[32], raw[XN_AUCTION_SESSION_SIZE], totals[24];
    uint8_t round_id[32], credit_key[32], credit_bytes[8];
    if (!xn_auction_name_key(session_key, label, llen))
        rollback(SBUF("auction key"), RC_STATE_ERR);
    auction_key(totals_key, 2, label, 0);
    int64_t length = state(totals, sizeof(totals), totals_key, 32);
    xn_auction_balances balances = {0};
    if (length == sizeof(totals)) {
        balances.held = xn_auction_read_u64(totals);
        balances.refundable = xn_auction_read_u64(totals + 8);
        balances.revenue = xn_auction_read_u64(totals + 16);
    } else if (length != DOESNT_EXIST) {
        rollback(SBUF("auction balances"), RC_STATE_ERR);
    }

    int64_t now = ledger_last_time();
    if (now < 0)
        rollback(SBUF("auction clock"), RC_STATE_ERR);
    xn_auction_session session;
    length = state(raw, sizeof(raw), session_key, 32);
    int64_t expected = otxn_param(round_id, sizeof(round_id), (uint32_t)"round", 5);
    if (length == DOESNT_EXIST) {
        if (expected != DOESNT_EXIST)
            rollback(SBUF("auction round changed"), RC_BAD_MEMO);
        uint8_t key[32], token[32], config[XN_AUCTION_CONFIG_SIZE], lengths;
        if (!make_token_key(key, label, llen, tld, 3) ||
            state(token, sizeof(token), key, 32) != DOESNT_EXIST ||
            !make_root_key(key, label, llen, tld, 3) ||
            state(token, sizeof(token), key, 32) != DOESNT_EXIST)
            rollback(SBUF("name already reserved"), RC_BAD_MEMO);
        if (util_sha512h(key, 32, (uint32_t)XN_AUCTION_CONFIG_KEY,
                sizeof(XN_AUCTION_CONFIG_KEY) - 1) != 32)
            rollback(SBUF("auction config key"), RC_STATE_ERR);
        length = state(config, sizeof(config), key, 32);
        uint8_t windows[32]={0};
        int key_size=util_sha512h(key,32,(uint32_t)"_auction_windows_v1",sizeof("_auction_windows_v1")-1);
        int64_t window_size=state(windows,32,key,32);
        const uint8_t *row=windows+8*(llen-1);
        uint64_t interval=xn_auction_read_u64(row);
        int active=(window_size==DOESNT_EXIST) | ((window_size==32) & (now>=(interval>>32)) & (now<(uint32_t)interval));
        xn_auction_policy policy;
        if (((key_size!=32) | !active) || length != sizeof(config) ||
            !xn_auction_decode_config(config, sizeof(config), &policy, &lengths) ||
            !(lengths & (1U << (llen - 1))) ||
            !xn_auction_open_session(&session, &balances, &policy, now, llen, amount, sender))
            rollback(SBUF("auction unavailable or bid below opening"), RC_BAD_MEMO);
        if (otxn_id(round_id, sizeof(round_id), 0) != sizeof(round_id))
            rollback(SBUF("auction round id"), RC_STATE_ERR);
    } else {
        if (length != sizeof(raw) || !xn_auction_decode_session(raw, &session))
            rollback(SBUF("auction session"), RC_STATE_ERR);
        if (expected != sizeof(round_id) || !id_equal(raw + 58, round_id))
            rollback(SBUF("auction round changed"), RC_BAD_MEMO);
        auction_key(credit_key, 3, session.leader, 20);
        ((xn_word *)credit_bytes)[0].value = 0;
        ((xn_word *)credit_bytes)[1].value = 0;
        length = state(credit_bytes, sizeof(credit_bytes), credit_key, 32);
        if ((length != DOESNT_EXIST) & (length != sizeof(credit_bytes)))
            rollback(SBUF("auction refund credit"), RC_STATE_ERR);
        uint64_t credit = xn_auction_read_u64(credit_bytes);
        if (!xn_auction_replace_bid(&session, &balances, &credit, now, amount, sender))
            rollback(SBUF("auction bid too low or ended"), RC_BAD_MEMO);
        xn_auction_write_u64(credit_bytes, credit);
        if (state_set(credit_bytes, sizeof(credit_bytes), credit_key, 32) != sizeof(credit_bytes))
            rollback(SBUF("auction refund write"), RC_STATE_ERR);
    }
    xn_auction_encode_session(raw, &session, round_id);
    xn_auction_write_u64(totals, balances.held);
    xn_auction_write_u64(totals + 8, balances.refundable);
    xn_auction_write_u64(totals + 16, balances.revenue);
    if (state_set(raw, sizeof(raw), session_key, 32) != sizeof(raw) ||
        state_set(totals, sizeof(totals), totals_key, 32) != sizeof(totals))
        rollback(SBUF("auction bid write"), RC_STATE_ERR);
    accept(SBUF("auction bid accepted"), RC_OK);
}

static int64_t auction_close_or_award(uint8_t op)
{
    uint8_t label[4], key[32], raw[XN_AUCTION_SESSION_SIZE], round_id[32];
    int llen = auction_read_lower("label", 5, label, sizeof(label), 0xA111);
    if (llen < 1 || llen > 4 ||
        otxn_param(round_id, sizeof(round_id), (uint32_t)"round", 5) != sizeof(round_id))
        rollback(SBUF("invalid auction round"), RC_BAD_MEMO);
    if (!xn_auction_name_key(key, label, llen))
        rollback(SBUF("auction key"), RC_STATE_ERR);

    xn_auction_session session;
    if (state(raw, sizeof(raw), key, 32) != sizeof(raw) ||
        !xn_auction_decode_session(raw, &session) ||
        !id_equal(round_id, raw + 58))
        rollback(SBUF("auction round changed"), RC_BAD_MEMO);

    const int mint = op != 3;
    if (mint) {
        uint8_t sender[20], token_key[32], token[32];
        const uint8_t tld[] = "xah";
        if (!xn_auction_can_award(op, session.phase, session.rules.ends_at) ||
            otxn_field(sender, 20, sfAccount) != 20 ||
            !equal_key20(session.leader, sender))
            rollback(SBUF("auction winner only or mint pending"), RC_BAD_MEMO);
        /* Issuance runs first and registers the pending token atomically. */
        if (!make_token_key(token_key, label, llen, tld, 3) ||
            state(token, sizeof(token), token_key, 32) != sizeof(token))
            rollback(SBUF("auction mint missing"), RC_STATE_ERR);
#ifdef XAHAUNAME_AUCTION_CLAIM_WITNESS
        uint8_t witness_key[32], award_key[32], witness[33];
        async_key(witness_key, "acw", token);
        async_key(award_key, "ard", round_id);
        witness[0] = 0;
        __builtin_memcpy(witness + 1, round_id, sizeof(round_id));
        if (state_set(witness, sizeof(witness), witness_key, 32) != sizeof(witness) ||
            state_set(token, sizeof(token), award_key, 32) != sizeof(token))
            rollback(SBUF("auction claim witness write"), RC_STATE_ERR);
#endif
        session.phase = XN_AUCTION_MINT_REQUESTED;
    } else {
        int64_t now = ledger_last_time();
        if (now < 0 || !xn_auction_close_session(&session, now))
            rollback(SBUF("auction active or already closed"), RC_BAD_MEMO);
    }

    xn_auction_encode_session(raw, &session, round_id);
    if (state_set(raw, sizeof(raw), key, 32) != sizeof(raw))
        rollback(SBUF("auction close write"), RC_STATE_ERR);
    if (mint)
        accept(SBUF("auction winner mint authorized"), RC_OK);
    accept(SBUF("auction winner fixed"), RC_OK);
}

static void enforce_auction_reservation(void)
{
    uint8_t version[1], op[1], label[4], tld[3], key[32], config[XN_AUCTION_CONFIG_SIZE];
    if (otxn_param(version, 1, (uint32_t)"xn_v", 4) != 1 || version[0] != 2 ||
        otxn_param(op, 1, (uint32_t)"op", 2) != 1 || (op[0] != 1 && op[0] != 2))
        return;
    int len = auction_read_lower("label", 5, label, sizeof(label), 0xA112);
    if (len < 1 || len > 4 ||
        auction_read_lower("tld", 3, tld, sizeof(tld), 0xA113) != 3 ||
        tld[0] != 'x' || tld[1] != 'a' || tld[2] != 'h')
        return;
    if (!xn_auction_name_key(key, label, len))
        rollback(SBUF("auction key"), RC_STATE_ERR);
    if (state(config, 1, key, 32) != DOESNT_EXIST)
        rollback(SBUF("auction name reserved"), XN_AUCTION_REQUIRED_RC);

    if (util_sha512h(key, 32, (uint32_t)XN_AUCTION_CONFIG_KEY,
            sizeof(XN_AUCTION_CONFIG_KEY) - 1) != 32)
        rollback(SBUF("auction config key"), RC_STATE_ERR);
    int64_t length = state(config, sizeof(config), key, 32);
    if (length == DOESNT_EXIST)
        return;
    int mask = length == sizeof(config) ? xn_auction_decode_lengths(config, sizeof(config)) : -1;
    if (mask < 0)
        rollback(SBUF("invalid auction config"), RC_STATE_ERR);
    if (mask & (1U << (len - 1)))
        rollback(SBUF("auction required"), XN_AUCTION_REQUIRED_RC);
}

static int64_t auction_refund(void)
{
    uint8_t sender[20], key[32], credit[8], pending[32], payout[32], row[28];
    if (otxn_field(sender, 20, sfAccount) != 20)
        rollback(SBUF("auction refund sender"), RC_BAD_MEMO);
    auction_key(key, 4, sender, 20);
    if (state(pending, sizeof(pending), key, 32) != DOESNT_EXIST)
        rollback(SBUF("auction refund pending"), RC_BAD_MEMO);
    auction_key(key, 3, sender, 20);
    if (state(credit, sizeof(credit), key, 32) != sizeof(credit))
        rollback(SBUF("no auction refund credit"), RC_BAD_MEMO);
    uint64_t amount = xn_auction_read_u64(credit);
    if (!amount || amount > XN_AUCTION_MAX_DROPS ||
        emit_stage(ttPAYMENT, 0, 0, 0, sender, amount, payout, 1000000) != RC_OK)
        rollback(SBUF("auction refund emission failed"), RC_EMIT_FAIL);
    if (state_set(credit, 0, key, 32) < 0)
        rollback(SBUF("auction refund debit"), RC_STATE_ERR);
    auction_key(key, 4, sender, 20);
    if (state_set(payout, sizeof(payout), key, 32) != sizeof(payout))
        rollback(SBUF("auction refund pending write"), RC_STATE_ERR);

    __builtin_memcpy(row, sender, 20);
    xn_auction_write_u64(row + 20, amount);
    async_key(key, "arf", payout);
    if (state_set(row, sizeof(row), key, 32) != sizeof(row))
        rollback(SBUF("auction refund journal"), RC_STATE_ERR);
    accept(SBUF("auction refund queued"), RC_OK);
}


#endif

static int64_t set_auction_config(void)
{
    uint8_t sender[20], raw[XN_AUCTION_CONFIG_SIZE], key[32], length_mask;
    xn_auction_policy policy;
    if (otxn_field(sender, sizeof(sender), sfAccount) != sizeof(sender) ||
        !is_owner_of_hook(sender))
        rollback(SBUF("owner only"), RC_NOT_ADMIN);

    int64_t length = otxn_param(raw, sizeof(raw), (uint32_t)"auction_config", 14);
    if (length != sizeof(raw) || !xn_auction_decode_config(raw, length, &policy, &length_mask))
        rollback(SBUF("invalid auction config"), RC_BAD_ADMIN_ARG);

    if (util_sha512h(key, sizeof(key), (uint32_t)XN_AUCTION_CONFIG_KEY,
            sizeof(XN_AUCTION_CONFIG_KEY) - 1) != sizeof(key) ||
        state_set(raw, sizeof(raw), key, sizeof(key)) != sizeof(raw))
        rollback(SBUF("auction config write failed"), RC_STATE_ERR);

    uint8_t windows[32]={0};
    if (util_sha512h(key,32,(uint32_t)"_auction_windows_v1",sizeof("_auction_windows_v1")-1)!=32)
        rollback(SBUF("window key"),RC_STATE_ERR);
    int64_t size=otxn_param(windows,32,(uint32_t)"auction_windows",15);
    if (size==DOESNT_EXIST) {
        if (state(windows,32,key,32)!=DOESNT_EXIST) rollback(SBUF("schedules required"),RC_BAD_ADMIN_ARG);
    } else {
        int valid=(size==32);
#pragma clang loop unroll(disable)
        for(int i=0;_g(0xA801,5),i<4;i++) {
            uint64_t interval=xn_auction_read_u64(windows+8*i);
            uint32_t start=interval>>32, end=(uint32_t)interval;
            valid &= !(length_mask & (1U<<i)) | ((start<end) & (start>=policy.opens_at) & (end<=policy.closes_at));
        }
        if (!valid) rollback(SBUF("invalid schedules"),RC_BAD_ADMIN_ARG);
        if (state_set(windows,32,key,32)!=32) rollback(SBUF("write schedules"),RC_STATE_ERR);
    }
    accept(SBUF("auction config set"), RC_OK);
}

#pragma clang attribute pop
__attribute__((flatten)) int64_t hook(uint32_t ctx)
{
    _g(1, 1);
    if (ctx != 0)
        accept(SBUF("next"), RC_OK);

    uint8_t op[1];
    int64_t length = otxn_param(op, sizeof(op), (uint32_t)"xn_auction", 10);
    if (length == DOESNT_EXIST) {
#ifdef XAHAUNAME_AUCTION_BID_PROBE
        int64_t type = otxn_type();
        if (type == ttPAYMENT)
            enforce_auction_reservation();
#endif
        accept(SBUF("next"), RC_OK);
    }
    if (length != 1)
        rollback(SBUF("invalid auction operation"), RC_BAD_MEMO);

    int64_t type = otxn_type();
    if (op[0] == 1 && type == ttINVOKE)
        return set_auction_config();
#ifdef XAHAUNAME_AUCTION_BID_PROBE
    if (op[0] == 2 && type == ttPAYMENT)
        return auction_bid();
    if ((op[0] == 3 || op[0] == 4 || op[0] == XN_AUCTION_FINALIZE) && type == ttINVOKE)
        return auction_close_or_award(op[0]);
    if (op[0] == 5 && type == ttINVOKE)
        return auction_refund();
#endif
    rollback(SBUF("auction operation unavailable"), RC_BAD_MEMO);
}

#ifdef XAHAUNAME_AUCTION_BID_PROBE
__attribute__((flatten)) int64_t cbak(uint32_t reason)
{
    _g(2, 1);
    uint8_t actual[32], journal[32], pending_key[32], current[32], row[28], key[32];
    uint8_t payer[20], dest[20], native[8], issuer[20], type[2];
    if (reason > 1 || otxn_id(actual, 32, 0) != 32)
        accept(SBUF("untracked auction callback"), RC_OK);
    async_key(journal, "arf", actual);
    if (state(row, sizeof(row), journal, 32) != sizeof(row))
        accept(SBUF("untracked auction callback"), RC_OK);

    auction_key(pending_key, 4, row, 20);
    int64_t tx = otxn_slot(1);
    uint64_t amount = xn_auction_read_u64(row + 20);
    if (state(current, sizeof(current), pending_key, 32) != sizeof(current) ||
        !id_equal(actual, current) ||
        tx < 0 || tx_slot_field(tx, sfTransactionType, type, 2) != 2 ||
        type[0] != 0 || type[1] != ttPAYMENT ||
        tx_slot_field(tx, sfAccount, payer, 20) != 20 || hook_account(issuer, 20) != 20 ||
        !equal_key20(payer, issuer) ||
        tx_slot_field(tx, sfDestination, dest, 20) != 20 || !equal_key20(dest, row) ||
        tx_slot_field(tx, sfAmount, native, 8) != 8 ||
        xn_auction_read_u64(native) != (0x4000000000000000ULL | amount))
        accept(SBUF("auction refund callback mismatch"), RC_STATE_ERR);

    int success = reason == 1 ? 0 : execution_success();
    if (success < 0) accept(SBUF("auction refund outcome unknown"), RC_STATE_ERR);
    uint8_t value[24];
    unsigned length;
    if (success) {
        auction_key(key, 2, row, 0);
        length = sizeof(value);
        if (state(value, length, key, 32) != length ||
            xn_auction_read_u64(value + 8) < amount)
            rollback(SBUF("auction refund reserve"), RC_STATE_ERR);
        xn_auction_write_u64(value + 8, xn_auction_read_u64(value + 8) - amount);
    } else {
        auction_key(key, 3, row, 20);
        length = 8;
        int64_t read = state(value, length, key, 32);
        if (read != DOESNT_EXIST && read != length)
            rollback(SBUF("auction refund credit"), RC_STATE_ERR);
        uint64_t available = read == DOESNT_EXIST ? 0 : xn_auction_read_u64(value);
        if (!xn_auction_can_credit(available, amount))
            rollback(SBUF("auction refund credit"), RC_STATE_ERR);
        xn_auction_write_u64(value, available + amount);
    }
    if (state_set(value, length, key, 32) != length ||
        state_set(row, 0, pending_key, 32) < 0 || state_set(row, 0, journal, 32) < 0)
        rollback(SBUF("auction refund settlement"), RC_STATE_ERR);
    if (success) accept(SBUF("auction refunded"), RC_OK);
    accept(SBUF("auction refund credit restored"), RC_OK);
}
#endif
