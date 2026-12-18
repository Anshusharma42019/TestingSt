import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BasePaymentGateway,
  MAX_TRANSACTION_FEE_PAISE,
  PaymentFactory,
  RazorpayGateway,
  StripeGateway,
  summarizeSettlement,
  type SettlementTransactionInput,
} from "../src/payment";

describe("Question 1: Payment Gateways & OOP", () => {
  it("RazorpayGateway calculates 2% fee in integer paise", () => {
    const gateway = PaymentFactory.getGateway("razorpay");
    assert.ok(gateway instanceof BasePaymentGateway);
    assert.ok(gateway instanceof RazorpayGateway);
    assert.equal(gateway.calculateFee(10_000), 200);
    assert.equal(gateway.calculateFee(10_050), 201);
  });

  it("StripeGateway calculates 2.9% + 300 paise fee in integer paise", () => {
    const gateway = PaymentFactory.getGateway("stripe");
    assert.ok(gateway instanceof BasePaymentGateway);
    assert.ok(gateway instanceof StripeGateway);
    assert.equal(gateway.calculateFee(10_000), 590);
    assert.equal(gateway.calculateFee(50_000), 1_750);
  });

  it("rejects non-positive or non-integer amounts", () => {
    const gateway = PaymentFactory.getGateway("razorpay");
    assert.throws(() => gateway.calculateFee(0));
    assert.throws(() => gateway.calculateFee(-100));
    assert.throws(() => gateway.calculateFee(10.5));
  });
});

describe("Question 1: summarizeSettlement", () => {
  it("sums SUCCESS transactions, caps individual fees at 50000 paise, and collects FAILED IDs", () => {
    const transactions: SettlementTransactionInput[] = [
      { id: "tx_1", amountInPaise: 100_000, feeInPaise: 2_000, status: "SUCCESS" },
      { id: "tx_2", amountInPaise: 5_000_000, feeInPaise: 100_000, status: "SUCCESS" },
      { id: "tx_3", amountInPaise: 25_000, feeInPaise: 500, status: "FAILED" },
      { id: "tx_4", amountInPaise: 50_000, feeInPaise: 1_000, status: "PENDING" },
      { id: "tx_5", amountInPaise: 10_000, feeInPaise: 300, status: "FAILED" },
    ];

    const summary = summarizeSettlement(transactions);

    assert.equal(summary.totalGrossPaise, 5_100_000);
    assert.equal(summary.totalFeePaise, 2_000 + MAX_TRANSACTION_FEE_PAISE);
    assert.equal(
      summary.netSettlementPaise,
      5_100_000 - (2_000 + MAX_TRANSACTION_FEE_PAISE)
    );
    assert.deepEqual(summary.failedTransactionIds, ["tx_3", "tx_5"]);
  });

  it("returns zeroes and empty failed list when there are no transactions", () => {
    const summary = summarizeSettlement([]);
    assert.deepEqual(summary, {
      totalGrossPaise: 0,
      totalFeePaise: 0,
      netSettlementPaise: 0,
      failedTransactionIds: [],
    });
  });
});
