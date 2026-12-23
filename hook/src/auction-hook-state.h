/* SPDX-License-Identifier: MIT */
#ifndef XAHAUNAME_AUCTION_HOOK_STATE_H
#define XAHAUNAME_AUCTION_HOOK_STATE_H

#include "auction-state.h"
#define XN_AUCTION_FINALIZE 6U

static inline int xn_auction_can_award(uint8_t op, uint8_t phase, uint64_t ends_at)
{
    if (phase == XN_AUCTION_AWAITING_CLAIM) return 1;
    if (op != XN_AUCTION_FINALIZE || phase != XN_AUCTION_OPEN) return 0;
    int64_t now = ledger_last_time();
    return now >= 0 && (uint64_t)now >= ends_at;
}

/* The caller supplies a validated label of one to four bytes. */
static inline int xn_auction_name_key(uint8_t *key, const uint8_t *label, unsigned length)
{
    uint8_t input[10] = {'x', 'n', 'a', 'u', 'c', 1, label[0]};
    if (length > 1) input[7] = label[1];
    if (length > 2) input[8] = label[2];
    if (length > 3) input[9] = label[3];
    return util_sha512h(key, 32, input, 6 + length) == 32;
}

#endif
