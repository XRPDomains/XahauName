#include "common.h"
static void record_referral(const uint8_t *payer, const uint8_t *recipient,
                            const uint8_t *treasury, uint64_t price,
                            const uint8_t *token_id)
{
    uint8_t row[71], key[32], txid[32], rate[2], zero[20] = {0};
    int size = otxn_param(row + 1, 20, (uint32_t)"referrer", 8);
    if (size == DOESNT_EXIST) return;
    if (size != 20 || equal_key20(row+1, payer) || equal_key20(row+1, recipient) ||
        equal_key20(row+1, treasury) || equal_key20(row+1, zero))
        rollback(SBUF("bad referrer"), RC_BAD_MEMO);
    if (util_sha512h(key, 32, (uint32_t)"_referral_rate_v1", sizeof("_referral_rate_v1") - 1) != 32)
        rollback(SBUF("referral rate key"), RC_STATE_ERR);
    int rate_len = state(rate, 2, key, 32);
    if (rate_len == DOESNT_EXIST) return;
    if (rate_len != 2) rollback(SBUF("referral rate read"), RC_STATE_ERR);
    uint32_t bps = ((uint32_t)rate[0] << 8) | rate[1];
    if (bps > 10000) rollback(SBUF("bad referral rate"), RC_STATE_ERR);
    if (bps == 0) return;

    row[0] = 1;
    for (int i = 0; GUARD(21), i < 20; i++) { row[21+i] = payer[i]; row[41+i] = recipient[i]; }
    row[61] = rate[0]; row[62] = rate[1];
#pragma clang loop unroll(full)
    for (int i = 0; i < 8; i++) row[63+i] = price >> (56-i*8);
    if (otxn_id(txid, 32, 0) != 32) rollback(SBUF("referral purchase hash"), RC_STATE_ERR);
    async_key(key, "ref", txid);
    if (state_set(row, sizeof(row), key, 32) != sizeof(row))
        rollback(SBUF("referral record write"), RC_STATE_ERR);
    uint8_t link[64];
    COPY_TX_FIXED(link, txid, 32);
    async_key(key, "mnt", token_id);
    if (state(link+32, 32, key, 32) != 32)
        rollback(SBUF("referral mint missing"), RC_STATE_ERR);
    async_key(key, "rbl", token_id);
    if (state_set(link, sizeof(link), key, 32) != sizeof(link))
        rollback(SBUF("referral link write"), RC_STATE_ERR);
}

static void record_buy_referral(const uint8_t *sender)
{
    if (otxn_type() != ttPAYMENT) return;
    uint8_t probe[20];
    if (otxn_param(probe, sizeof(probe), (uint32_t)"referrer", 8) == DOESNT_EXIST) return;
    uint8_t key[32], prices[PRICING_LEN], label[64], recipient[20], treasury[20], destination[20];
    if (hook_account(treasury, 20) != 20 || otxn_field(destination, 20, sfDestination) != 20 ||
        !equal_key20(destination, treasury)) return;
    int len = parse_lower_field(0, 0, "label", 5, label, sizeof(label));
    if (len <= 0) rollback(SBUF("bad referral label"), RC_BAD_MEMO);
    make_pricing_key(key);
    if (state(prices, sizeof(prices), key, 32) != PRICING_LEN || prices[0] != PRICING_VERSION)
        rollback(SBUF("pricing not set"), RC_PRICING_NOT_SET);
    int tier = len < 10 ? len : 10;
    uint64_t price = 0;
#pragma clang loop unroll(full)
    for (int i = 0; i < 8; i++) price = (price << 8) | prices[1+(tier-1)*8+i];
    int supplied = parse_hex20_field(0, 0, "recipient", 9, recipient);
    if (supplied < 0)
        rollback(SBUF("bad referral recipient"), RC_BAD_MEMO);
    uint8_t tld[16], token_id[32];
    int tlen = parse_lower_field(0, 0, "tld", 3, tld, sizeof(tld));
    if (tlen <= 0 || !make_token_key(key, label, len, tld, tlen) ||
        state(token_id, 32, key, 32) != 32)
        rollback(SBUF("referral token missing"), RC_STATE_ERR);
    record_referral(sender, supplied ? recipient : sender, treasury, price, token_id);
}

static int64_t do_set_referral_rate(const uint8_t *sender)
{
    if (!is_owner_of_hook(sender)) rollback(SBUF("not admin"), RC_NOT_ADMIN);
    if (otxn_type() != ttINVOKE) rollback(SBUF("referral config requires Invoke"), RC_BAD_ADMIN_ARG);
    uint8_t key[32], rate[2];
    if (otxn_param(rate, sizeof(rate), (uint32_t)"ref_bps", 7) != sizeof(rate) ||
        (((uint32_t)rate[0] << 8) | rate[1]) > 10000)
        rollback(SBUF("bad referral rate"), RC_BAD_ADMIN_ARG);
    if (util_sha512h(key, 32, (uint32_t)"_referral_rate_v1", sizeof("_referral_rate_v1") - 1) != 32 || state_set(rate, 2, key, 32) != 2)
        rollback(SBUF("referral rate write"), RC_STATE_ERR);
    uint8_t budget[8];
    int budget_len = otxn_param(budget, sizeof(budget), (uint32_t)"ref_budget", 10);
    if (budget_len != DOESNT_EXIST) {
        uint64_t amount = 0;
        if (budget_len != sizeof(budget)) rollback(SBUF("bad referral budget"), RC_BAD_ADMIN_ARG);
#pragma clang loop unroll(full)
        for (int i = 0; i < 8; i++) amount = (amount << 8) | budget[i];
        if (amount > 0x3FFFFFFFFFFFFFFFULL)
            rollback(SBUF("bad referral budget"), RC_BAD_ADMIN_ARG);
        if (util_sha512h(key, 32, (uint32_t)"_referral_budget_v1", sizeof("_referral_budget_v1") - 1) != 32 ||
            state_set(budget, 8, key, 32) != 8)
            rollback(SBUF("referral budget write"), RC_STATE_ERR);
    }
    accept(SBUF("referral rate set"), RC_OK);
    return RC_OK;
}
#pragma clang attribute pop
__attribute__((flatten)) int64_t hook(uint32_t ctx){
    _g(1,1);
    int tt=otxn_type();
    if((tt!=ttPAYMENT&&tt!=ttINVOKE)||ctx!=0)accept(SBUF("ignored"),0);
    uint8_t marker[1],op[1],sender[20],label[64],tld[16],root[32],value[ROOT_LEN];
    if(otxn_param(marker,1,(uint32_t)"xn_v",4)!=1||marker[0]!=2)accept(SBUF("not v2"),0);
    if(otxn_param(op,1,(uint32_t)"op",2)!=1)rollback(SBUF("missing op"),RC_BAD_MEMO);
    if (op[0] == 20) {
        if (otxn_field(sender,20,sfAccount)!=20) rollback(SBUF("sender"),RC_BAD_MEMO);
        return do_set_referral_rate(sender);
    }
    if (op[0] == 2 && tt == ttPAYMENT) {
        if (otxn_field(sender,20,sfAccount)!=20) rollback(SBUF("sender"),RC_BAD_MEMO);
        record_buy_referral(sender);
        accept(SBUF("next"),0);
    }
    if(!((op[0]>=3&&op[0]<=7)||op[0]==9||op[0]==21))accept(SBUF("next"),0);
    if(otxn_field(sender,20,sfAccount)!=20)rollback(SBUF("sender"),RC_BAD_MEMO);
    if(op[0]==9&&is_owner_of_hook(sender))accept(SBUF("admin reset"),0);
    int llen=parse_lower_field(0,0,"label",5,label,64),tlen=parse_lower_field(0,0,"tld",3,tld,16);
    if(llen<=0||tlen<=0)rollback(SBUF("domain required"),RC_BAD_MEMO);
    const uint8_t *owned_label=label;
    if (op[0]==21) {
        if (tt!=ttPAYMENT || llen>57 || validate_tld_format(tld,tlen) || !tld_in_list(tld,tlen))
            rollback(SBUF("bad subname mint"),RC_BAD_MEMO);
        int dot=-1;
        for (int i=0; GUARD(58), i<llen; i++) {
            if (label[i]=='.') {
                if (dot>=0) rollback(SBUF("one subname level"),RC_BAD_MEMO);
                dot=i;
            } else if (!is_allowed_label_char(label[i])) rollback(SBUF("bad subname character"),RC_BAD_MEMO);
        }
        if (dot<1 || dot>=llen-1 || label[0]=='-' || label[dot-1]=='-')
            rollback(SBUF("bad subname label"),RC_BAD_MEMO);
        owned_label=label+dot+1;
        llen-=dot+1;
    }
    uint8_t identity_key[32],identity[32];
    if(!make_token_key(identity_key,owned_label,llen,tld,tlen))rollback(SBUF("identity key"),RC_STATE_ERR);
    int mapped=state(identity,32,identity_key,32);
    if(mapped==DOESNT_EXIST){
        uint8_t uri[70],issuer[20];int n=build_uri(uri,70,owned_label,llen,tld,tlen);
        if(n<1||hook_account(issuer,20)!=20||!compute_uritoken_id(identity,issuer,uri,n)||
           state_set(identity,32,identity_key,32)!=32)rollback(SBUF("legacy identity"),RC_STATE_ERR);
    }else if(mapped!=32)rollback(SBUF("identity state"),RC_STATE_ERR);
    authorize_owner(owned_label,llen,tld,tlen,sender,root,value);
    accept(SBUF("authorized"),0);
}
