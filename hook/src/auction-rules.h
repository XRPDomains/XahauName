/* SPDX-License-Identifier: MIT */
#ifndef XAHAUNAME_AUCTION_RULES_H
#define XAHAUNAME_AUCTION_RULES_H

#include <stdint.h>

#define XN_AUCTION_BPS 10000U
#define XN_AUCTION_MAX_DROPS 100000000000000000ULL

typedef struct {
    uint64_t opens_at, closes_at;
    uint64_t opening_drops[4];
    uint64_t min_increment_drops;
    uint32_t increment_bps;
    uint32_t duration, extension_window, max_extension;
} xn_auction_policy;

typedef struct {
    uint64_t ends_at, latest_end;
    uint64_t leading_drops, min_increment_drops;
    uint32_t increment_bps, extension_window;
} xn_auction_round;

static inline int xn_auction_valid_policy(const xn_auction_policy *policy)
{
    return policy->opens_at < policy->closes_at && policy->duration > 0 &&
        policy->extension_window <= policy->duration &&
        policy->extension_window <= policy->max_extension &&
        policy->min_increment_drops > 0 &&
        policy->min_increment_drops <= XN_AUCTION_MAX_DROPS &&
        policy->increment_bps <= XN_AUCTION_BPS &&
        policy->opening_drops[0] > 0 && policy->opening_drops[0] <= XN_AUCTION_MAX_DROPS &&
        policy->opening_drops[1] > 0 && policy->opening_drops[1] <= XN_AUCTION_MAX_DROPS &&
        policy->opening_drops[2] > 0 && policy->opening_drops[2] <= XN_AUCTION_MAX_DROPS &&
        policy->opening_drops[3] > 0 && policy->opening_drops[3] <= XN_AUCTION_MAX_DROPS;
}

static inline int xn_auction_open(xn_auction_round *round, const xn_auction_policy *policy,
    uint64_t now, unsigned label_length, uint64_t amount)
{
    if (!xn_auction_valid_policy(policy) || label_length < 1 || label_length > 4 ||
        now < policy->opens_at || now >= policy->closes_at ||
        amount < policy->opening_drops[label_length - 1] || amount > XN_AUCTION_MAX_DROPS ||
        now > UINT64_MAX - policy->duration - policy->max_extension)
        return 0;

    round->ends_at = now + policy->duration;
    round->latest_end = round->ends_at + policy->max_extension;
    round->leading_drops = amount;
    round->min_increment_drops = policy->min_increment_drops;
    round->increment_bps = policy->increment_bps;
    round->extension_window = policy->extension_window;
    return 1;
}

static inline uint64_t xn_auction_next_minimum(const xn_auction_round *round)
{
    uint64_t price = round->leading_drops;
    uint32_t bps = round->increment_bps;
    uint64_t percentage = (price / XN_AUCTION_BPS) * bps +
        ((price % XN_AUCTION_BPS) * bps + XN_AUCTION_BPS - 1) / XN_AUCTION_BPS;
    uint64_t increment = percentage > round->min_increment_drops ?
        percentage : round->min_increment_drops;
    return increment <= XN_AUCTION_MAX_DROPS - price ? price + increment : 0;
}

static inline int xn_auction_raise(xn_auction_round *round, uint64_t now, uint64_t amount)
{
    if (now >= round->ends_at || amount > XN_AUCTION_MAX_DROPS)
        return 0;
    uint64_t minimum = xn_auction_next_minimum(round);
    if (!minimum || amount < minimum)
        return 0;

    uint64_t remaining = round->ends_at - now;
    uint64_t window = round->extension_window;
    /* Use masks so the WASM validator sees no extra nested block here.
     * Outside the window, the mask discards the unsigned subtraction. */
    uint64_t in_window = 0 - (uint64_t)(remaining < window);
    uint64_t extension = (window - remaining) & in_window;
    uint64_t room = round->latest_end - round->ends_at;
    uint64_t use_room = 0 - (uint64_t)(room < extension);
    round->ends_at += extension ^ ((extension ^ room) & use_room);
    round->leading_drops = amount;
    return 1;
}

#endif
