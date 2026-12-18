/* SPDX-License-Identifier: MIT */
#ifndef XAHAUNAME_AUCTION_STATE_H
#define XAHAUNAME_AUCTION_STATE_H

#include "auction-config.h"
#include "auction-ledger.h"

#define XN_AUCTION_SESSION_SIZE 90U
#define XN_AUCTION_BALANCES_SIZE 24U

static inline void xn_auction_write_u64(uint8_t *bytes, uint64_t value)
{
    bytes[0] = value >> 56;
    bytes[1] = value >> 48;
    bytes[2] = value >> 40;
    bytes[3] = value >> 32;
    bytes[4] = value >> 24;
    bytes[5] = value >> 16;
    bytes[6] = value >> 8;
    bytes[7] = value;
}

static inline void xn_auction_encode_session(uint8_t *raw, const xn_auction_session *session,
    const uint8_t *round_id)
{
    raw[0] = 1;
    raw[1] = session->phase;
    xn_auction_write_u64(raw + 2, session->rules.ends_at);
    xn_auction_write_u64(raw + 10, session->rules.latest_end);
    xn_auction_write_u64(raw + 18, session->rules.leading_drops);
    xn_auction_write_u64(raw + 26, session->rules.min_increment_drops);
    unsigned bps = session->rules.increment_bps;
    raw[34] = bps >> 8;
    raw[35] = bps;
    unsigned window = session->rules.extension_window;
    raw[36] = window >> 8;
    raw[37] = window;
    __builtin_memcpy(raw + 38, session->leader, 20);
    __builtin_memcpy(raw + 58, round_id, 32);
}

static inline int xn_auction_decode_session(const uint8_t *raw, xn_auction_session *session)
{
    if (raw[0] != 1 || raw[1] > XN_AUCTION_MINT_REQUESTED)
        return 0;
    session->phase = raw[1];
    session->rules.ends_at = xn_auction_read_u64(raw + 2);
    session->rules.latest_end = xn_auction_read_u64(raw + 10);
    session->rules.leading_drops = xn_auction_read_u64(raw + 18);
    session->rules.min_increment_drops = xn_auction_read_u64(raw + 26);
    session->rules.increment_bps = xn_auction_read_u16(raw + 34);
    session->rules.extension_window = xn_auction_read_u16(raw + 36);
    __builtin_memcpy(session->leader, raw + 38, 20);
    return session->rules.ends_at <= session->rules.latest_end &&
        session->rules.leading_drops > 0 &&
        session->rules.leading_drops <= XN_AUCTION_MAX_DROPS &&
        session->rules.min_increment_drops > 0 &&
        session->rules.min_increment_drops <= XN_AUCTION_MAX_DROPS &&
        session->rules.increment_bps <= XN_AUCTION_BPS;
}

#endif
