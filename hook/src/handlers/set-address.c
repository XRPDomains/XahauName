#include "common.h"

static int64_t do_address(int operation,const uint8_t *sender)
{
    uint8_t label[64],tld[16],root[32],value[ROOT_LEN],key[32],idx[RECIDX_LEN],addr[128];
    int llen=parse_lower_field(0,0,"label",5,label,64),tlen=parse_lower_field(0,0,"tld",3,tld,16);
    int64_t coin=parse_uint_field_strict(0,0,"coinType",8);
    if(llen<=0||tlen<=0||coin<0||coin>65535)rollback(SBUF("bad address fields"),RC_BAD_MEMO);
    int length=0;
    if(operation==4){
        uint8_t hex[256];int n=otxn_param(hex,256,(uint32_t)"addr",4);
        if(n<2||(n&1))rollback(SBUF("bad addr"),RC_BAD_MEMO);
        length=n/2;
        /* 256 hex characters contain at most 128 bytes, plus the loop exit. */
        for(int i=0;GUARD(129),i<length;i++){
            int hi=hex_nibble(hex[2*i]),lo=hex_nibble(hex[2*i+1]);
            if(hi<0||lo<0)rollback(SBUF("bad addr"),RC_BAD_MEMO);
            addr[i]=(hi<<4)|lo;
        }
    }
    require_owner(label,llen,tld,tlen,sender,root,value);
    if(!make_addr_key(key,label,llen,tld,tlen,(uint32_t)coin))rollback(SBUF("address key"),RC_STATE_ERR);
    load_records_index(idx,label,llen,tld,tlen);
    int changed=operation==4?recidx_add_coin(idx,(uint16_t)coin):recidx_remove_coin(idx,(uint16_t)coin);
    if(operation==4&&changed==0)rollback(SBUF("index full"),RC_INDEX_FULL);
    if(changed==1&&!save_records_index(idx,label,llen,tld,tlen))rollback(SBUF("index write"),RC_STATE_ERR);
    int written=state_set(addr,length,key,32);
    if(written<0||(operation==4&&written!=length))rollback(SBUF("address write"),RC_STATE_ERR);
    if(operation==4)accept(SBUF("addr set"),0);
    accept(SBUF("addr cleared"),0);
}
#define SUBNAME_SLOTS 4
#define SUBNAME_LABEL 10
#define SUBNAME_ROW 31

static int64_t do_set_subname(const uint8_t *sender)
{
    if (otxn_type() != ttINVOKE) rollback(SBUF("subname requires Invoke"), RC_BAD_MEMO);
    uint8_t label[64], tld[16], child[SUBNAME_LABEL], address[20];
    int llen = parse_lower_field(0, 0, "label", 5, label, sizeof(label));
    int tlen = parse_lower_field(0, 0, "tld", 3, tld, sizeof(tld));
    int size = otxn_param(child, sizeof(child), (uint32_t)"child", 5);
    if (llen <= 0 || tlen <= 0 || size < 1 || size > SUBNAME_LABEL)
        rollback(SBUF("bad subname"), RC_BAD_MEMO);
    for (int i = 0; GUARD(11), i < size; i++) {
        uint8_t ch = child[i];
        if (!((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') ||
              (ch == '-' && i > 0 && i < size - 1)))
            rollback(SBUF("bad subname"), RC_BAD_MEMO);
    }

    for (int i = size; GUARD(11), i < SUBNAME_LABEL; i++) child[i] = 0;
    int enabled = parse_bool_field(0, 0, "flag", 4);
    if (enabled < 0 || (enabled && otxn_param(address, sizeof(address), (uint32_t)"addr", 4) != 20))
        rollback(SBUF("bad subname address"), RC_BAD_MEMO);

    uint8_t root_key[32], root[ROOT_LEN], key[32], rows[1 + SUBNAME_SLOTS * SUBNAME_ROW];
    require_owner(label, llen, tld, tlen, sender, root_key, root);
    if (!make_subnames_key(key, root_key)) rollback(SBUF("subname key"), RC_STATE_ERR);
    int length = state(rows, sizeof(rows), key, 32);
    if (length == DOESNT_EXIST) { rows[0] = 1; length = 1; }
    if (length < 1 || length > sizeof(rows) || rows[0] != 1 || (length - 1) % SUBNAME_ROW)
        rollback(SBUF("bad subname state"), RC_STATE_ERR);

    int count = (length - 1) / SUBNAME_ROW;
    int index = count;
    for (int i = 0; GUARD(5), i < count; i++) {
        uint8_t *row = rows + 1 + i * SUBNAME_ROW;
        unsigned difference = row[0] ^ size;
#pragma clang loop unroll(full)
        for (int j = 0; j < SUBNAME_LABEL; j++) difference |= row[1+j] ^ child[j];
        if (difference == 0) {
            index = i;
            break;
        }
    }
    if (enabled) {
        if (index >= SUBNAME_SLOTS) rollback(SBUF("subname limit"), RC_BAD_MEMO);
        uint8_t *row = rows + 1 + index * SUBNAME_ROW;
        row[0] = size;

#pragma clang loop unroll(full)
        for (int i = 0; i < SUBNAME_LABEL; i++) row[1+i] = child[i];

#pragma clang loop unroll(full)
        for (int i = 0; i < 20; i++) row[1+SUBNAME_LABEL+i] = address[i];
        if (index == count) length += SUBNAME_ROW;
    } else if (index < count) {
        uint8_t *row = rows + 1 + index * SUBNAME_ROW;
        uint8_t *last = rows + 1 + (count - 1) * SUBNAME_ROW;

#pragma clang loop unroll(full)
        for (int i = 0; i < SUBNAME_ROW; i++) row[i] = last[i];
        length -= SUBNAME_ROW;
    }
    int write_size = length == 1 ? 0 : length;
    if (state_set(rows, write_size, key, 32) < 0) rollback(SBUF("subname write"), RC_STATE_ERR);
    accept(SBUF("subname updated"), RC_OK);
    return RC_OK;
}
#pragma clang attribute pop

__attribute__((flatten)) int64_t hook(uint32_t ctx){_g(1,1);uint8_t sender[20];int operation=entry_operation(ctx,sender);const uint8_t*m=0;int ml=0;if(operation==19)return do_set_subname(sender);if(operation==4||operation==5)return do_address(operation,sender);accept(SBUF("next"),0);}
