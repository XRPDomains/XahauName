#include "common.h"

static int primary_keys_equal(const uint8_t *a, const uint8_t *b)
{
    const xn_word *x = (const xn_word *)a, *y = (const xn_word *)b;
    return !((x[0].value ^ y[0].value) | (x[1].value ^ y[1].value) |
             (x[2].value ^ y[2].value) | (x[3].value ^ y[3].value) |
             (x[4].value ^ y[4].value) | (x[5].value ^ y[5].value) |
             (x[6].value ^ y[6].value) | (x[7].value ^ y[7].value));
}

int64_t do_set_primary(const uint8_t *memo, int ml, const uint8_t *sender20)
{
    uint8_t label[64], tld[16];
    int llen = parse_lower_field(memo, ml, "label", 5, label, 64);
    int tlen = parse_lower_field(memo, ml, "tld",   3, tld,   16);
    if (llen <= 0 || tlen <= 0) rollback(SBUF("bad memo"), RC_BAD_MEMO);
    int flag = parse_bool_field(memo, ml, "flag", 4);
    if (flag < 0) rollback(SBUF("bad flag"), RC_BAD_MEMO);

    uint8_t root_key[32], root_val[ROOT_LEN];
    require_owner(label, llen, tld, tlen, sender20, root_key, root_val);

    uint8_t po_key[32]; make_primary_of_key(po_key, sender20);
    uint8_t zero[1] = { 0 };

    if (flag) {
        uint8_t prev[32];
        if (state(prev, 32, po_key, 32) == 32) {
            int same = primary_keys_equal(prev, root_key);
            if (!same) {
                uint8_t prev_root[ROOT_LEN];
                if (state(prev_root, ROOT_LEN, prev, 32) == ROOT_LEN) {
                    prev_root[ROOT_OFF_FLAGS] &= (uint8_t)~ROOT_FLAG_PRIMARY;
                    if (state_set(prev_root, ROOT_LEN, prev, 32) != ROOT_LEN)
                        rollback(SBUF("prev w"), RC_STATE_ERR);
                }
            }
        }
        root_val[ROOT_OFF_FLAGS] |= ROOT_FLAG_PRIMARY;
        if (state_set(root_val, ROOT_LEN, root_key, 32) != ROOT_LEN)
            rollback(SBUF("root w"), RC_STATE_ERR);
        if (state_set(root_key, 32, po_key, 32) != 32)
            rollback(SBUF("po w"), RC_STATE_ERR);
    } else {
        root_val[ROOT_OFF_FLAGS] &= (uint8_t)~(ROOT_FLAG_PRIMARY|ROOT_FLAG_LOCKED);
        if (state_set(root_val, ROOT_LEN, root_key, 32) != ROOT_LEN)
            rollback(SBUF("root w"), RC_STATE_ERR);
        uint8_t prev[32];
        if (state(prev, 32, po_key, 32) == 32) {
            int same = primary_keys_equal(prev, root_key);
            if (same && state_set(zero, 0, po_key, 32) < 0)
                rollback(SBUF("po del"), RC_STATE_ERR);
        }
    }
    accept(SBUF("primary"), RC_OK);
    return RC_OK;
}

int64_t do_reset(const uint8_t *memo, int ml, const uint8_t *sender20)
{
    uint8_t label[64], tld[16];
    int llen = parse_lower_field(memo, ml, "label", 5, label, 64);
    int tlen = parse_lower_field(memo, ml, "tld",   3, tld,   16);
    if (llen <= 0 || tlen <= 0) rollback(SBUF("bad memo"), RC_BAD_MEMO);

    uint8_t root_key[32];
    if (!make_root_key(root_key, label, llen, tld, tlen))
        rollback(SBUF("key err"), RC_STATE_ERR);
    uint8_t root_val[ROOT_LEN];
    if (state(root_val, ROOT_LEN, root_key, 32) != ROOT_LEN)
        rollback(SBUF("not reg"), RC_DOMAIN_NOT_REG);

    int is_owner = 1;
    for (int i = 0; GUARD(21), i < 20; i++)
        if (root_val[ROOT_OFF_OWNER + i] != sender20[i]) { is_owner = 0; break; }
    int is_admin_now = is_owner_of_hook(sender20);
    if (!is_owner && !is_admin_now)
        rollback(SBUF("not authorized"), RC_NOT_ADMIN);

    uint8_t owner20[20];
    for (int i = 0; GUARD(21), i < 20; i++) owner20[i] = root_val[ROOT_OFF_OWNER + i];

    uint8_t po_key[32]; make_primary_of_key(po_key, owner20);
    uint8_t prev[32]; uint8_t zero[1] = { 0 };
    if (state(prev, 32, po_key, 32) == 32) {
        int same = 1;
        for (int i = 0; GUARD(33), i < 32; i++)
            if (prev[i] != root_key[i]) { same = 0; break; }
        if (same && state_set(zero, 0, po_key, 32) < 0) rollback(SBUF("primary clear"), RC_STATE_ERR);
    }
    root_val[ROOT_OFF_FLAGS] &= (uint8_t)~(ROOT_FLAG_PRIMARY|ROOT_FLAG_LOCKED);
    if (state_set(root_val, ROOT_LEN, root_key, 32) != ROOT_LEN) rollback(SBUF("root w"), RC_STATE_ERR);

    uint8_t idx[RECIDX_LEN];
    if (load_records_index(idx, label, llen, tld, tlen)) {
        if (!clear_indexed_records(idx, label, llen, tld, tlen, root_key, 0))
            rollback(SBUF("records clear"), RC_STATE_ERR);
        
        uint8_t rk[32];
        if (!make_records_key(rk, label, llen, tld, tlen) || state_set(zero, 0, rk, 32) < 0) rollback(SBUF("index clear"), RC_STATE_ERR);
    }
    accept(SBUF("reset"), RC_OK);
    return RC_OK;
}
#pragma clang attribute pop

__attribute__((flatten)) int64_t hook(uint32_t ctx){
    _g(1,1);
    uint8_t sender[20];
    int64_t type = otxn_type();
    if (ctx == 0 && type == ttINVOKE) {
        uint8_t mask[1], key[32];
        int64_t size = otxn_param(mask, 1, (uint32_t)"xn_reg_locks", 12);
        if (size != DOESNT_EXIST) {
            if (otxn_field(sender, 20, sfAccount) != 20 || !is_owner_of_hook(sender))
                rollback(SBUF("owner only"), RC_NOT_ADMIN);
            if (size != 1 || mask[0] > 15) rollback(SBUF("bad registration locks"), RC_BAD_ADMIN_ARG);
            if (util_sha512h(key, 32, (uint32_t)"_registration_locks", sizeof("_registration_locks")-1) != 32)
                rollback(SBUF("registration lock key"), RC_STATE_ERR);
            if (state_set(mask, 1, key, 32) != 1) rollback(SBUF("registration locks write"), RC_STATE_ERR);
            accept(SBUF("registration locks set"), RC_OK);
        }
    }
    int operation=entry_operation(ctx,sender);const uint8_t*m=0;int ml=0;if(operation==3)return do_set_primary(m,ml,sender);if(operation==9)return do_reset(m,ml,sender);accept(SBUF("next"),0);}
