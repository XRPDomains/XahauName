/* SPDX-License-Identifier: MIT */
#ifndef XAHAUNAME_AUCTION_CONFIG_H
#define XAHAUNAME_AUCTION_CONFIG_H

#include "auction-rules.h"

#define XN_AUCTION_CONFIG_SIZE 68U
#define XN_AUCTION_CONFIG_KEY "_auction_config_v1"
#define XN_AUCTION_REQUIRED_RC 70
#define XN_AUCTION_ALL_LENGTHS 15U

/* Wire layout: version, length selection, two timestamps, four opening prices,
 * fixed increment, percentage increment, duration, extension window and cap.
 * Timestamps and amounts are uint64. Duration is uint32, extensions are uint16.
 * Durations and extensions are measured in seconds. Amounts are in drops.
 */
static inline uint16_t xn_auction_read_u16(const uint8_t *input)
{
    return (uint16_t)((uint16_t)input[0] << 8 | input[1]);
}

static inline uint64_t xn_auction_read_u64(const uint8_t *input)
{
    return (uint64_t)xn_auction_read_u16(input) << 48 |
        (uint64_t)xn_auction_read_u16(input + 2) << 32 |
        (uint64_t)xn_auction_read_u16(input + 4) << 16 |
        xn_auction_read_u16(input + 6);
}

static inline int xn_auction_decode_lengths(const uint8_t *input, unsigned length)
{
    if (length != XN_AUCTION_CONFIG_SIZE)
        return -1;
    if (input[0] == 1 && input[1] <= 1)
        return input[1] ? XN_AUCTION_ALL_LENGTHS : 0;
    if (input[0] == 2 && input[1] <= XN_AUCTION_ALL_LENGTHS)
        return input[1];
    return -1;
}

static inline int xn_auction_decode_config(const uint8_t *input, unsigned length,
    xn_auction_policy *policy, uint8_t *length_mask)
{
    int lengths = xn_auction_decode_lengths(input, length);
    if (lengths < 0)
        return 0;

    policy->opens_at = xn_auction_read_u64(input + 2);
    policy->closes_at = xn_auction_read_u64(input + 10);
    policy->opening_drops[0] = xn_auction_read_u64(input + 18);
    policy->opening_drops[1] = xn_auction_read_u64(input + 26);
    policy->opening_drops[2] = xn_auction_read_u64(input + 34);
    policy->opening_drops[3] = xn_auction_read_u64(input + 42);
    policy->min_increment_drops = xn_auction_read_u64(input + 50);
    policy->increment_bps = xn_auction_read_u16(input + 58);
    policy->duration = (uint32_t)xn_auction_read_u16(input + 60) << 16 |
        xn_auction_read_u16(input + 62);
    policy->extension_window = xn_auction_read_u16(input + 64);
    policy->max_extension = xn_auction_read_u16(input + 66);
    if (!xn_auction_valid_policy(policy))
        return 0;

    *length_mask = (uint8_t)lengths;
    return 1;
}

#endif
