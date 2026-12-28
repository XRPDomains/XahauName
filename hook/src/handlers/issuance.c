#include "common.h"
#include "auction-config.h"
#ifdef XAHAUNAME_AUCTION_AWARD_PROBE
#include "auction-hook-state.h"
#include "auction-state.h"
#endif

static int read_issuance_label(const char *field, int field_len, uint8_t *out,
    int capacity, uint32_t guard_id)
{
    int count = parse_str_field(0, 0, field, field_len, out, capacity);
    for (int i = 0; _g(guard_id, capacity + 1), i < count; ++i)
        if (out[i] >= 'A' && out[i] <= 'Z') out[i] += 32;
    return count;
}

static void registration_lock_key(uint8_t *key)
{
    if (util_sha512h(key, 32, (uint32_t)"_registration_locks", sizeof("_registration_locks") - 1) != 32)
        rollback(SBUF("registration lock key"), RC_STATE_ERR);
}

static void enforce_short_name_auction(const uint8_t *tld, int tlen, int llen)
{
    if (llen > 4 || tlen != 3 || tld[0] != 'x' || tld[1] != 'a' || tld[2] != 'h')
        return;

    uint8_t key[32], config[XN_AUCTION_CONFIG_SIZE];
    registration_lock_key(key);
    uint8_t locks[1] = {0};
    int64_t size = state(locks, 1, key, 32);
    if (((size != 1) & (size != DOESNT_EXIST)) | (locks[0] > 15))
        rollback(SBUF("bad registration locks"), RC_STATE_ERR);
    if (locks[0] & (1U << (llen - 1))) rollback(SBUF("registration length locked"), RC_PAUSED);
    if (util_sha512h(key, sizeof(key), (uint32_t)XN_AUCTION_CONFIG_KEY,
            sizeof(XN_AUCTION_CONFIG_KEY) - 1) != sizeof(key))
        rollback(SBUF("auction config key"), RC_STATE_ERR);

    int64_t length = state(config, sizeof(config), key, sizeof(key));
    if (length == DOESNT_EXIST)
        return;
    if (length != sizeof(config))
        rollback(SBUF("invalid auction config"), RC_STATE_ERR);
    int mask = xn_auction_decode_lengths(config, sizeof(config));
    if (mask < 0)
        rollback(SBUF("invalid auction config"), RC_STATE_ERR);
    if (mask & (1U << (llen - 1)))
        rollback(SBUF("auction required"), XN_AUCTION_REQUIRED_RC);
}

int64_t do_mint_shared(const uint8_t *label, int llen,
                       const uint8_t *tld,   int tlen,
                       const uint8_t *destination20,
                       uint64_t amount_drops,
                       uint32_t payment_flags, const uint8_t *payer)
{
    reject_custom_uri();
    
    uint8_t pk[32];
    if (!make_paused_key(pk)) rollback(SBUF("pause key"), RC_STATE_ERR);
    uint8_t pf[1];
    int64_t pause_len = state(pf, sizeof(pf), pk, sizeof(pk));
    if (pause_len != DOESNT_EXIST) {
        if (pause_len != 1 || pf[0] != 1) rollback(SBUF("pause state"), RC_STATE_ERR);
        rollback(SBUF("paused"), RC_PAUSED);
    }


    uint8_t root_key[32];
    if (!make_root_key(root_key, label, llen, tld, tlen))
        rollback(SBUF("key err"), RC_STATE_ERR);
    uint8_t probe[ROOT_LEN];
    uint8_t recovery[32]; recovery_key(recovery,root_key);
    if(state(probe,ROOT_LEN,recovery,32)!=DOESNT_EXIST)rollback(SBUF("domain needs reconciliation"),RC_STATE_ERR);
    if (state(probe, ROOT_LEN, root_key, 32) == ROOT_LEN)
        rollback(SBUF("already reg"), RC_ALREADY_REG);

    uint8_t token_key[32], existing_id[32];
    if(!make_token_key(token_key,label,llen,tld,tlen)) rollback(SBUF("token key"),RC_STATE_ERR);
    int mapped=state(existing_id,32,token_key,32);
    if(mapped==32) {
        if(pending_exists(existing_id)) rollback(SBUF("already pending"),RC_ALREADY_PENDING);
        rollback(SBUF("domain reserved"),RC_ALREADY_REG);
    }
    if(mapped!=DOESNT_EXIST) rollback(SBUF("token map read"),RC_STATE_ERR);
    uint8_t name[70],uri[TOKEN_URI_MAX],base_key[32];
    int name_len=build_uri(name,70,label,llen,tld,tlen);
    if(name_len<1||!make_uri_base_key(base_key)) rollback(SBUF("uri err"),RC_STATE_ERR);
    int base_len=state(uri,URI_BASE_MAX,base_key,32);
    if(base_len<10||base_len>URI_BASE_MAX) rollback(SBUF("uri base not set"),RC_URI_BASE_NOT_SET);
    XN_COPY(uri+base_len,name,name_len);
    int uri_len=base_len+name_len;

    uint8_t issuer[20];
    if (hook_account(issuer, sizeof(issuer)) != sizeof(issuer))
        rollback(SBUF("issuer read"), RC_STATE_ERR);
    uint8_t utid[URITOKENID_LEN];
    if (!compute_uritoken_id(utid, issuer, uri, uri_len))
        rollback(SBUF("utid err"), RC_STATE_ERR);

    if (pending_exists(utid))
        rollback(SBUF("already pending"), RC_ALREADY_PENDING);

    uint8_t label_key[32];
    if(!make_label_of_key(label_key,utid)||state_set(name,name_len,label_key,32)!=name_len ||
       state_set(utid,32,token_key,32)!=32) rollback(SBUF("identity map w"),RC_STATE_ERR);
    
    int ec = emit_correlated(ttURITOKEN_MINT,uri,uri_len,utid,0,0,"mnt");
    if (ec != RC_OK) rollback(SBUF("emit fail"), RC_EMIT_FAIL);

    if (!write_pending(utid, destination20, amount_drops, 0))
        rollback(SBUF("pending w"), RC_STATE_ERR);

    if (payer && !equal_key20(payer, destination20)) {
        uint8_t key[32];
        async_key(key, "pyr", utid);
        if (state_set(payer, 20, key, 32) != 20)
            rollback(SBUF("refund payer write"), RC_STATE_ERR);
    }

    accept(SBUF("minting"), RC_OK);
    return RC_OK;
}
// Invoked only after a correlated, successful offer callback.
static void settle_offer_referral(const uint8_t *id, const uint8_t *pending)
{
    uint8_t key[32], link[64], current_mint[32], row[71], locked[32], payout[32];
    async_key(key, "rbl", id);
    if (state(link, sizeof(link), key, 32) != sizeof(link)) return;
    async_key(key, "mnt", id);
    if (state(current_mint, 32, key, 32) != 32 || !id_equal(current_mint, link+32)) return;
    async_key(key, "ref", link);
    if (state(row, sizeof(row), key, 32) != sizeof(row) || row[0] != 1 ||
        !equal_key20(row+41, pending)) return;

    uint32_t bps = ((uint32_t)row[61] << 8) | row[62];
    uint64_t price = 0;
#pragma clang loop unroll(full)
    for (int i = 0; i < 8; i++) price = (price << 8) | row[63+i];
    if (!bps || bps > 10000 || price > 0x3FFFFFFFFFFFFFFFULL) return;
    uint64_t drops = (price / 10000) * bps + (price % 10000) * bps / 10000;
    if (!drops || drops > 1000000) return;

    // Reserve principal and the maximum emission fee before making an attempt.
    const uint64_t fee_cap = 50000;
    uint8_t budget_key[32], budget[8];
    if (util_sha512h(budget_key, 32, (uint32_t)"_referral_budget_v1", sizeof("_referral_budget_v1") - 1) != 32 ||
        state(budget, 8, budget_key, 32) != 8) return;
    uint64_t remaining = 0;
#pragma clang loop unroll(full)
    for (int i = 0; i < 8; i++) remaining = (remaining << 8) | budget[i];
    if (remaining > 0x3FFFFFFFFFFFFFFFULL || remaining < drops + fee_cap) return;

    // The wallet marker and purchase hash bind one automatic attempt to one beneficiary.
    async_key(key, "rfw", row+41);
#pragma clang loop unroll(full)
    for (int i = 24; i < 32; i++) key[i] = 0;
    if (state(locked, 32, key, 32) != DOESNT_EXIST) return;
    if (state_set(link, 32, key, 32) != 32) return;
    remaining -= drops + fee_cap;
#pragma clang loop unroll(full)
    for (int i = 0; i < 8; i++) budget[i] = remaining >> (56-i*8);
    if (state_set(budget, 8, budget_key, 32) != 8)
        rollback(SBUF("payout budget write failed"), RC_STATE_ERR);
    if (emit_stage(ttPAYMENT, 0, 0, link, row+1, drops, payout, fee_cap) != RC_OK) return;
    async_key(key, "rpy", link);
    if (state_set(payout, 32, key, 32) != 32)
        rollback(SBUF("payout journal write failed"), RC_STATE_ERR);
}
#pragma clang attribute pop
__attribute__((flatten)) int64_t cbak(uint32_t reason)
{
    _g(2, 1);
    if (reason > 1) accept(SBUF("unknown reason"), RC_CBAK_UNKNOWN);
    int64_t tx = otxn_slot(1);
    uint8_t type[2], account[20], issuer[20], id[32], uri[TOKEN_URI_MAX+1];
    if (tx < 0 || tx_slot_field(tx, sfTransactionType, type, 2) != 2 ||
        tx_slot_field(tx, sfAccount, account, 20) != 20 || hook_account(issuer, 20) != 20 ||
        !bytes_equal(account, issuer, 20))
        accept(SBUF("unknown callback"), RC_CBAK_UNKNOWN);
    int tt = ((int)type[0] << 8) | type[1], uri_len = 0;
    const char *tag;
    if (tt == ttURITOKEN_MINT) {
        int vl = tx_slot_field(tx, sfURI, uri, sizeof(uri));
        
        if (vl < 2 || uri[0] < 1 || uri[0] > TOKEN_URI_MAX || vl != uri[0] + 1)
            accept(SBUF("bad callback uri"), RC_CBAK_UNKNOWN);
        uri_len = uri[0];
        if (!compute_uritoken_id(id, issuer, uri + 1, uri_len))
            accept(SBUF("bad callback id"), RC_CBAK_UNKNOWN);
        tag = "mnt";
    } else if (tt == ttURITOKEN_CREATE_SELL_OFFER) {
        if (tx_slot_field(tx, sfURITokenID, id, 32) != 32)
            accept(SBUF("no callback id"), RC_CBAK_UNKNOWN);
        tag = "ofr";
    } else if (tt == ttPAYMENT) {
        if (tx_slot_field(tx, sfInvoiceID, id, 32) != 32)
            accept(SBUF("untracked payment"), RC_OK);
        tag = "rfd";
    } else accept(SBUF("untracked callback"), RC_OK);

    uint8_t key[32], expected[32], actual[32], pending[PENDING_LEN];
    async_key(key, tag, id);
    if (state(expected, 32, key, 32) != 32 || otxn_id(actual, 32, 0) != 32 ||
        !bytes_equal(expected, actual, 32))
        accept(SBUF("uncorrelated callback"), RC_CBAK_UNKNOWN);
    make_pending_key(key, id);
    if (state(pending, PENDING_LEN, key, 32) != PENDING_LEN)
        accept(SBUF("already settled"), RC_OK);
    int success = reason == 1 ? 0 : execution_success();
    if (success < 0) accept(SBUF("outcome unavailable"), RC_CBAK_UNKNOWN);
    if (tt == ttPAYMENT) {
        if (!success) accept(SBUF("refund requires recovery"), RC_EMIT_FAIL);
        if (!clear_pending(id) || !erase_async("mnt", id) || !erase_async("ofr", id) ||
            !erase_async("rfd", id) || !erase_async("pyr", id)) rollback(SBUF("refund settle w"), RC_STATE_ERR);

        if(!(pending[28]&0x80)) {
            uint8_t name[70],tk[32],mapped[32],zero[1]={0};
            make_label_of_key(key,id); int n=state(name,70,key,32),dot=-1;
            if(n<1||n>70) rollback(SBUF("refund identity"),RC_STATE_ERR);
            for(int i=n-1;GUARD(70),i>=0;i--) if(name[i]=='.'){dot=i;break;}
            if(n<1||n>70||dot<1||dot>=n-1||!make_token_key(tk,name,dot,name+dot+1,n-dot-1)||
               state(mapped,32,tk,32)!=32||!id_equal(mapped,id)) rollback(SBUF("refund identity"),RC_STATE_ERR);
            if(state_set(zero,0,tk,32)<0||state_set(zero,0,key,32)<0) rollback(SBUF("refund map w"),RC_STATE_ERR);
        }
        accept(SBUF("refunded"), RC_OK);
    }
    async_key(key, "rfd", id);
    int rfd = state(actual, 32, key, 32);
    if (rfd == 32) accept(SBUF("refund pending"), RC_OK);
    if (rfd != DOESNT_EXIST) rollback(SBUF("refund read"), RC_STATE_ERR);
    if (!success) {
        uint64_t amount = 0;
#pragma clang loop unroll(full)
        for (int i = 0; i < 8; i++) amount = (amount << 8) | pending[20 + i];
        if (amount == 0) {
#ifdef XAHAUNAME_AUCTION_RECOVERY_PROBE
            uint8_t witness[33], recovery[1];
            async_key(key, "acw", id);
            if (state(witness, sizeof(witness), key, 32) == sizeof(witness) && witness[0] == 0) {
                recovery[0] = tt == ttURITOKEN_MINT ? 1 : 2;
                async_key(key, "aof", id);
                if (state_set(recovery, sizeof(recovery), key, 32) != sizeof(recovery))
                    rollback(SBUF("auction recovery marker write"), RC_STATE_ERR);
                accept(SBUF("auction issuance recovery required"), RC_OK);
            }
#endif
            accept(SBUF("zero refund requires recovery"), RC_EMIT_FAIL);
        }
        uint8_t payer[20];
        async_key(key, "pyr", id);
        int payer_len = state(payer, 20, key, 32);
        if (payer_len != 20 && payer_len != DOESNT_EXIST)
            rollback(SBUF("refund payer read"), RC_STATE_ERR);
        if (emit_correlated(ttPAYMENT, 0, 0, id, payer_len == 20 ? payer : pending, amount, "rfd") != RC_OK)
            rollback(SBUF("refund emit failed"), RC_EMIT_FAIL);
        accept(SBUF("refund queued"), RC_OK);
    }
    if (tt == ttURITOKEN_MINT) {
        async_key(key, "ofr", id);
        int already = state(actual, 32, key, 32);
        if (already == 32) accept(SBUF("offer already queued"), RC_OK);
        if (already != DOESNT_EXIST) rollback(SBUF("offer read"), RC_STATE_ERR);
        
        make_pending_key(key,id); pending[28]|=0x80;
        if(state_set(pending,PENDING_LEN,key,32)!=PENDING_LEN) rollback(SBUF("mint flag w"),RC_STATE_ERR);
        if (emit_correlated(ttURITOKEN_CREATE_SELL_OFFER, 0, 0, id, pending, 0, "ofr") != RC_OK)
            rollback(SBUF("offer emit failed"), RC_EMIT_FAIL);
        accept(SBUF("offer queued"), RC_OK);
    }
    settle_offer_referral(id, pending);
    accept(SBUF("awaiting claim"), RC_OK);
}

__attribute__((flatten)) int64_t hook(uint32_t ctx)
{
    _g(1,1);
    int64_t type = otxn_type();
    if (ctx != 0) accept(SBUF("weak ignored"), RC_OK);

    uint8_t label[64], tld[16], destination[20], sender[20];
    int llen, tlen;
    uint32_t flags = 0;
    uint64_t drops = 0;
    const uint8_t *payer = 0;
#ifdef XAHAUNAME_AUCTION_AWARD_PROBE
    uint8_t auction_op[1];
    if (type == ttINVOKE && otxn_param(auction_op, 1, (uint32_t)"xn_auction", 10) == 1 &&
        (auction_op[0] == 4 || auction_op[0] == XN_AUCTION_FINALIZE)) {
        uint8_t key[32], round[32], award[XN_AUCTION_SESSION_SIZE];
        llen = read_issuance_label("label", 5, label, 4, 0xA102);
        if (llen < 1 || llen > 4 || otxn_field(destination, 20, sfAccount) != 20)
            rollback(SBUF("invalid auction mint"), RC_BAD_MEMO);
        if (!xn_auction_name_key(key, label, llen) ||
            state(award, sizeof(award), key, 32) != sizeof(award) || award[0] != 1 ||
            !xn_auction_can_award(auction_op[0], award[1], xn_auction_read_u64(award + 2)) ||
            !equal_key20(award + 38, destination) ||
            otxn_param(round, sizeof(round), (uint32_t)"round", 5) != sizeof(round) ||
            !id_equal(round, award + 58))
            rollback(SBUF("invalid auction award"), RC_BAD_MEMO);
        tld[0] = 'x'; tld[1] = 'a'; tld[2] = 'h'; tlen = 3;
        goto mint;
    }
#endif
    if (type != ttPAYMENT) accept(SBUF("ignored"), RC_OK);
    uint8_t marker[1], op[1];
    if (otxn_param(marker, 1, (uint32_t)"xn_v", 4) != 1 || marker[0] != 2)
        accept(SBUF("not v2"), RC_OK);
    if (otxn_field(sender, 20, sfAccount) != 20) rollback(SBUF("sender"), RC_BAD_MEMO);
    if (otxn_param(op, 1, (uint32_t)"op", 2) != 1 ||
        ((op[0] > 17 && op[0] != 21) || op[0] == 15 || op[0] == 8))
        rollback(SBUF("unknown op"), RC_UNKNOWN_OP);

    int operation = op[0];
    if (operation != 1 && operation != 2 && operation != 21) accept(SBUF("next"), RC_OK);
    if (operation == 1 && !is_owner_of_hook(sender)) rollback(SBUF("owner only"), RC_NOT_ADMIN);
    if (operation != 1) payer = sender;
    int valid = 0;
    drops = read_payment_amount_drops(&valid);
    if (!valid) rollback(SBUF("native only"), RC_IOU_REJECTED);
    uint8_t f[4];
    if (otxn_field(f, 4, sfFlags) == 4)
        flags = ((uint32_t)f[0]<<24) | ((uint32_t)f[1]<<16) | ((uint32_t)f[2]<<8) | f[3];
    if (flags & tfPartialPayment) rollback(SBUF("partial payment"), RC_PARTIAL_PAYMENT);

    llen = read_issuance_label("label", 5, label, sizeof(label), 0xA103);
    tlen = read_issuance_label("tld", 3, tld, sizeof(tld), 0xA104);
    if (llen <= 0 || tlen <= 0) rollback(SBUF("bad memo"), RC_BAD_MEMO);
    if (operation != 21) {
        int rc = validate_name(label, llen, tld, tlen);
        if (rc) rollback(SBUF("name invalid"), rc);
        enforce_short_name_auction(tld, tlen, llen);
    } else if (llen > 57 || tlen < 2 || tlen > 8) {
        rollback(SBUF("bad subname length"), RC_BAD_MEMO);
    }
    if (operation == 2 || operation == 21) {
        uint8_t key[32], price[PRICING_LEN];
        make_pricing_key(key);
        if (state(price, PRICING_LEN, key, 32) != PRICING_LEN || price[0] != PRICING_VERSION)
            rollback(SBUF("pricing not set"), RC_PRICING_NOT_SET);
        int tier = llen < 10 ? llen : 10;
        uint64_t required = 0;
#pragma clang loop unroll(full)
        for (int i = 0; i < 8; ++i) required = (required << 8) | price[1 + (tier - 1) * 8 + i];
        if (drops < required) rollback(SBUF("underpayment"), RC_UNDERPAYMENT);
    }
    int recipient = parse_hex20_field(0, 0, "recipient", 9, destination);
    if (recipient < 0) rollback(SBUF("bad recipient"), RC_BAD_MEMO);
    if (recipient == 0) __builtin_memcpy(destination, sender, 20);
#ifdef XAHAUNAME_AUCTION_AWARD_PROBE
mint:
#endif
    return do_mint_shared(label, llen, tld, tlen, destination, drops, flags, payer);
}
