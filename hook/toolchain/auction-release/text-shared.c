#include "common.h"
static int64_t change_text(int operation,const uint8_t *sender)
{
    uint8_t label[64], tld[16], tkey[40], value[128];
    int llen=parse_lower_field(0,0,"label",5,label,sizeof(label));
    int tlen=parse_lower_field(0,0,"tld",3,tld,sizeof(tld));
    int klen=parse_lower_field(0,0,"key",3,tkey,sizeof(tkey));
    if (llen<=0 || tlen<=0 || klen<=0) rollback(SBUF("bad memo"),RC_BAD_MEMO);
    int vlen=0;
    if (operation==6) {
        vlen=parse_str_field(0,0,"value",5,value,sizeof(value));
        if (vlen<=0) rollback(SBUF("bad memo"),RC_BAD_MEMO);
        for (int i=0;GUARD(42),i<klen;i++) {
            uint8_t ch=tkey[i];
            if (!((ch>='a'&&ch<='z')||(ch>='0'&&ch<='9')||ch=='.'||ch=='_'||ch=='-'))
                rollback(SBUF("bad text key"),RC_BAD_MEMO);
        }
    }
    uint8_t root[32], root_value[ROOT_LEN], key[32], index[RECIDX_LEN];
    require_owner(label,llen,tld,tlen,sender,root,root_value);
    if (!make_text_key(key,label,llen,tld,tlen,tkey,klen)) rollback(SBUF("text key"),RC_STATE_ERR);
    int existed=load_records_index(index,label,llen,tld,tlen), changed=0;
    if (operation==7) {
        if (existed) changed=recidx_remove_text_all(index,root,key,tkey,klen);
    } else {
        changed=recidx_add_text_std(index,(const char*)tkey,klen);
        if (!changed) changed=recidx_add_custom(index,root,key,tkey,klen);
        if (!changed) rollback(SBUF("text index full"),RC_INDEX_FULL);
    }
    if (changed==1 && !save_records_index(index,label,llen,tld,tlen)) rollback(SBUF("idx w"),RC_STATE_ERR);
    if (state_set(value,vlen,key,32)!=vlen) rollback(SBUF("text write"),RC_STATE_ERR);
    if (operation==7) accept(SBUF("text cleared"),RC_OK);
    accept(SBUF("text set"),RC_OK);
    return RC_OK;
}
#pragma clang attribute pop
__attribute__((flatten)) int64_t hook(uint32_t ctx)
{
    _g(1,1);
    uint8_t sender[20], profile[5];
    int op=entry_operation(ctx,sender);
    if (op==6 && otxn_param(profile,5,(uint32_t)"profile",7)!=DOESNT_EXIST) accept(SBUF("next"),0);
    if (op!=6 && op!=7) accept(SBUF("next"),0);
    return change_text(op,sender);
}
