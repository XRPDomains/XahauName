/* SPDX-License-Identifier: MIT */
#ifndef XAHAUNAME_AUCTION_LEDGER_H
#define XAHAUNAME_AUCTION_LEDGER_H

#include "auction-rules.h"

typedef enum {
    XN_AUCTION_OPEN,
    XN_AUCTION_AWAITING_CLAIM,
    XN_AUCTION_CLAIMED,
    XN_AUCTION_REFUND_CREDITED,
    XN_AUCTION_MINT_REQUESTED
} xn_auction_phase;

typedef struct {
    xn_auction_round rules;
    uint8_t leader[20];
    xn_auction_phase phase;
} xn_auction_session;

typedef struct {
    uint64_t held;
    uint64_t refundable;
    uint64_t revenue;
} xn_auction_balances;

typedef struct {
    uint64_t available;
    uint64_t pending;
} xn_auction_refund;

static inline int xn_auction_can_credit(uint64_t balance, uint64_t amount)
{
    return balance <= XN_AUCTION_MAX_DROPS && amount <= XN_AUCTION_MAX_DROPS - balance;
}

/* The caller must prove the name and session key are unoccupied. */
static inline int xn_auction_open_session(xn_auction_session *session,
    xn_auction_balances *balances, const xn_auction_policy *policy, uint64_t now,
    unsigned label_length, uint64_t amount, const uint8_t bidder[20])
{
    if (!xn_auction_can_credit(balances->held, amount) ||
        !xn_auction_open(&session->rules, policy, now, label_length, amount))
        return 0;

    __builtin_memcpy(session->leader, bidder, sizeof(session->leader));
    session->phase = XN_AUCTION_OPEN;
    balances->held += amount;
    return 1;
}

/* The caller resolves refund_credit from the previous leader before applying the bid. */
static inline int xn_auction_replace_bid(xn_auction_session *session,
    xn_auction_balances *balances, uint64_t *refund_credit, uint64_t now,
    uint64_t amount, const uint8_t bidder[20])
{
    uint64_t old_bid = session->rules.leading_drops;
    if (session->phase != XN_AUCTION_OPEN || balances->held < old_bid ||
        !xn_auction_can_credit(balances->held - old_bid, amount) ||
        !xn_auction_can_credit(balances->refundable, old_bid) ||
        !xn_auction_can_credit(*refund_credit, old_bid) ||
        !xn_auction_raise(&session->rules, now, amount))
        return 0;

    balances->held = balances->held - old_bid + amount;
    balances->refundable += old_bid;
    *refund_credit += old_bid;
    __builtin_memcpy(session->leader, bidder, sizeof(session->leader));
    return 1;
}

static inline int xn_auction_close_session(xn_auction_session *session, uint64_t now)
{
    if (session->phase != XN_AUCTION_OPEN || now < session->rules.ends_at)
        return 0;
    session->phase = XN_AUCTION_AWAITING_CLAIM;
    return 1;
}

/* Call only after verifying the token, offer and winner against a validated claim. */
static inline int xn_auction_confirm_claim(xn_auction_session *session,
    xn_auction_balances *balances, const uint8_t claimant[20])
{
    uint64_t amount = session->rules.leading_drops;
    if (session->phase != XN_AUCTION_MINT_REQUESTED ||
        __builtin_memcmp(session->leader, claimant, sizeof(session->leader)) != 0 ||
        balances->held < amount || !xn_auction_can_credit(balances->revenue, amount))
        return 0;

    balances->held -= amount;
    balances->revenue += amount;
    session->phase = XN_AUCTION_CLAIMED;
    return 1;
}

/* Call only after proving that mint or claim can no longer succeed for this session. */
static inline int xn_auction_cancel_award(xn_auction_session *session,
    xn_auction_balances *balances, uint64_t *winner_credit)
{
    uint64_t amount = session->rules.leading_drops;
    if (session->phase != XN_AUCTION_AWAITING_CLAIM || balances->held < amount ||
        !xn_auction_can_credit(balances->refundable, amount) ||
        !xn_auction_can_credit(*winner_credit, amount))
        return 0;

    balances->held -= amount;
    balances->refundable += amount;
    *winner_credit += amount;
    session->phase = XN_AUCTION_REFUND_CREDITED;
    return 1;
}

/* The caller binds the in-flight amount to the emitted transaction ID and payee. */
static inline int xn_auction_reserve_refund(xn_auction_refund *refund,
    const xn_auction_balances *balances, uint64_t amount)
{
    if (refund->pending || !amount || amount > refund->available ||
        amount > balances->refundable)
        return 0;
    refund->available -= amount;
    refund->pending = amount;
    return 1;
}

/* The caller must verify the callback matches the in-flight transaction. */
static inline int xn_auction_finish_refund(xn_auction_refund *refund,
    xn_auction_balances *balances, int confirmed)
{
    uint64_t amount = refund->pending;
    if (!amount || amount > balances->refundable)
        return 0;

    if (confirmed) {
        balances->refundable -= amount;
    } else {
        if (!xn_auction_can_credit(refund->available, amount))
            return 0;
        refund->available += amount;
    }
    refund->pending = 0;
    return 1;
}

#endif
