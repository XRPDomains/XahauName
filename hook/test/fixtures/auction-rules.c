#include <stdio.h>
#include "auction-ledger.h"
#include "auction-config.h"
#include "auction-state.h"

int main(void)
{

    uint64_t clock = 1234;
    xn_auction_policy policy = {
        .opens_at = clock + 100, .closes_at = clock + 200,
        .opening_drops = {20, 10, 5, 2},
        .min_increment_drops = 1, .increment_bps = 500,
        .duration = 100, .extension_window = 5, .max_extension = 8
    };
    xn_auction_round round;
    if (xn_auction_open(&round, &policy, clock + 99, 1, 20) ||
        xn_auction_open(&round, &policy, clock + 200, 1, 20) ||
        xn_auction_open(&round, &policy, clock + 100, 5, 20) ||
        xn_auction_open(&round, &policy, clock + 100, 1, 19)) {
        fputs("invalid opening accepted\n", stderr);
        return 1;
    }

    if (!xn_auction_open(&round, &policy, clock + 100, 1, 21) ||
        xn_auction_next_minimum(&round) != 23 ||
        xn_auction_raise(&round, clock + 199, 22) || round.ends_at != clock + 200) {
        fputs("opening or bid threshold\n", stderr);
        return 2;
    }

    policy.increment_bps = 10000;
    policy.extension_window = 0;
    if (!xn_auction_raise(&round, clock + 199, 23) || round.ends_at != clock + 204 ||
        !xn_auction_raise(&round, clock + 203, 25) || round.ends_at != clock + 208 ||
        !xn_auction_raise(&round, clock + 207, 27) || round.ends_at != clock + 208 ||
        xn_auction_raise(&round, clock + 208, 29)) {
        fputs("snapshot or extension cap\n", stderr);
        return 3;
    }

    if (!xn_auction_open(&round, &policy, clock + 199, 4, XN_AUCTION_MAX_DROPS) ||
        xn_auction_next_minimum(&round) != 0 ||
        xn_auction_raise(&round, clock + 200, XN_AUCTION_MAX_DROPS)) {
        fputs("maximum bid boundary\n", stderr);
        return 4;
    }

    const uint8_t first[20] = {1}, winner[20] = {2};
    xn_auction_session sale, failed_sale;
    xn_auction_balances balances = {0};
    uint64_t first_credit = 0, winner_credit = 0;
    policy.increment_bps = 500;
    if (!xn_auction_open_session(&sale, &balances, &policy, clock + 100, 1, 20, first) ||
        !xn_auction_open_session(&failed_sale, &balances, &policy, clock + 100, 4, 2, winner) ||
        xn_auction_replace_bid(&sale, &balances, &first_credit, clock + 150, 20, winner) ||
        balances.held != 22 || first_credit != 0 ||
        !xn_auction_replace_bid(&sale, &balances, &first_credit, clock + 150, 21, winner) ||
        balances.held != 23 || balances.refundable != 20 || first_credit != 20 ||
        balances.revenue != 0) {
        fputs("bid accounting across concurrent sessions\n", stderr);
        return 5;
    }

    if (xn_auction_close_session(&sale, clock + 199) ||
        xn_auction_confirm_claim(&sale, &balances, winner) ||
        !xn_auction_close_session(&sale, clock + 200) ||
        xn_auction_close_session(&sale, clock + 200) ||
        xn_auction_confirm_claim(&sale, &balances, winner)) {
        fputs("claim requires requested mint\n", stderr);
        return 6;
    }
    sale.phase = XN_AUCTION_MINT_REQUESTED;
    if (xn_auction_confirm_claim(&sale, &balances, first) ||
        !xn_auction_confirm_claim(&sale, &balances, winner) ||
        xn_auction_confirm_claim(&sale, &balances, winner) ||
        xn_auction_cancel_award(&sale, &balances, &winner_credit) ||
        balances.held != 2 || balances.revenue != 21 || balances.refundable != 20) {
        fputs("claim accounting and replay\n", stderr);
        return 6;
    }

    if (!xn_auction_close_session(&failed_sale, clock + 200) ||
        !xn_auction_cancel_award(&failed_sale, &balances, &winner_credit) ||
        xn_auction_cancel_award(&failed_sale, &balances, &winner_credit) ||
        xn_auction_confirm_claim(&failed_sale, &balances, winner) ||
        balances.held != 0 || balances.revenue != 21 ||
        balances.refundable != 22 || winner_credit != 2) {
        fputs("cancel accounting and replay\n", stderr);
        return 7;
    }

    xn_auction_refund refund = {.available = first_credit};
    if (xn_auction_reserve_refund(&refund, &balances, 21) ||
        !xn_auction_reserve_refund(&refund, &balances, 20) ||
        xn_auction_reserve_refund(&refund, &balances, 20) ||
        balances.refundable != 22 || refund.available != 0 ||
        !xn_auction_finish_refund(&refund, &balances, 0) ||
        refund.available != 20 || balances.refundable != 22 ||
        !xn_auction_reserve_refund(&refund, &balances, 20) ||
        !xn_auction_finish_refund(&refund, &balances, 1) ||
        xn_auction_finish_refund(&refund, &balances, 1) ||
        balances.refundable != winner_credit) {
        fputs("refund reservation, failure and replay\n", stderr);
        return 8;
    }

    policy.opens_at = clock;
    policy.closes_at = clock + 15 * 60;
    policy.duration = 2 * 60;
    policy.extension_window = 15;
    policy.max_extension = 30;
    if (!xn_auction_open(&round, &policy, clock, 1, 20) ||
        !xn_auction_raise(&round, clock + 119, 21) || round.ends_at != clock + 134 ||
        !xn_auction_raise(&round, clock + 133, 23) || round.ends_at != clock + 148 ||
        !xn_auction_raise(&round, clock + 147, 25) || round.ends_at != clock + 150 ||
        xn_auction_raise(&round, clock + 150, 27)) {
        fputs("short Testnet schedule\n", stderr);
        return 9;
    }

    uint8_t encoded[XN_AUCTION_CONFIG_SIZE] = {
        [0] = 1, [1] = 1, [17] = 100,
        [25] = 20, [33] = 10, [41] = 5, [49] = 2, [57] = 1,
        [58] = 1, [59] = 244, [61] = 2, [62] = 163,
        [65] = 15, [67] = 30
    };
    uint8_t length_mask;
    if (!xn_auction_decode_config(encoded, sizeof(encoded), &policy, &length_mask) ||
        length_mask != 15 || policy.duration != 48 * 60 * 60 || policy.increment_bps != 500 ||
        xn_auction_decode_config(encoded, sizeof(encoded) - 1, &policy, &length_mask)) {
        fputs("versioned auction configuration\n", stderr);
        return 10;
    }
    encoded[0] = 2;
    encoded[1] = 8;
    if (!xn_auction_decode_config(encoded, sizeof(encoded), &policy, &length_mask) ||
        length_mask != 8)
        return 11;
    encoded[1] = 12;
    if (xn_auction_decode_lengths(encoded, sizeof(encoded)) != 12)
        return 12;
    encoded[1] = 16;
    if (xn_auction_decode_config(encoded, sizeof(encoded), &policy, &length_mask))
        return 13;

    uint8_t stored[XN_AUCTION_SESSION_SIZE], round_id[32] = {42};
    xn_auction_session decoded;
    xn_auction_encode_session(stored, &sale, round_id);
    if (!xn_auction_decode_session(stored, &decoded) ||
        decoded.phase != XN_AUCTION_CLAIMED ||
        decoded.rules.leading_drops != 21 ||
        decoded.leader[0] != winner[0] || stored[58] != 42)
        return 14;
    stored[1] = 255;
    if (xn_auction_decode_session(stored, &decoded))
        return 15;

    puts("auction rules and accounting passed");
}
