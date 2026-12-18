import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/server/app";
import { signWebhookPayload } from "../src/server/webhook";
import type { PaymentTransaction, SettlementSummary } from "../src/payment";

const TEST_SECRET = "test_webhook_secret_12345";

describe("Question 2: Express Payment Gateway API", () => {
  let server: Server;
  let baseUrl: string;

  before(async () => {
    const app = createApp({ webhookSecret: TEST_SECRET });
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const address = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("POST /api/payments/create validates input (400), creates PENDING (201), and enforces idempotency (200)", async () => {
    // 400 on invalid amount
    const badRes = await fetch(`${baseUrl}/api/payments/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amountInPaise: -500,
        provider: "razorpay",
        idempotencyKey: "key-bad",
      }),
    });
    assert.equal(badRes.status, 400);

    // 400 on invalid provider
    const badProviderRes = await fetch(`${baseUrl}/api/payments/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amountInPaise: 10_000,
        provider: "paypal",
        idempotencyKey: "key-bad-provider",
      }),
    });
    assert.equal(badProviderRes.status, 400);

    // 201 on valid create
    const createRes = await fetch(`${baseUrl}/api/payments/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amountInPaise: 100_000,
        provider: "razorpay",
        idempotencyKey: "idem-order-1",
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as PaymentTransaction;
    assert.equal(created.amountInPaise, 100_000);
    assert.equal(created.feeInPaise, 2_000);
    assert.equal(created.provider, "razorpay");
    assert.equal(created.status, "PENDING");
    assert.equal(created.idempotencyKey, "idem-order-1");

    // 200 on duplicate idempotencyKey
    const replayRes = await fetch(`${baseUrl}/api/payments/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amountInPaise: 100_000,
        provider: "razorpay",
        idempotencyKey: "idem-order-1",
      }),
    });
    assert.equal(replayRes.status, 200);
    const replayed = (await replayRes.json()) as PaymentTransaction;
    assert.equal(replayed.id, created.id);
  });

  it("POST /api/payments/webhook verifies HMAC-SHA256 (401) and enforces PENDING -> SUCCESS|FAILED state guard (409)", async () => {
    // Create two orders
    const r1 = await fetch(`${baseUrl}/api/payments/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amountInPaise: 50_000,
        provider: "stripe",
        idempotencyKey: "idem-wh-1",
      }),
    });
    const order1 = (await r1.json()) as PaymentTransaction;

    const r2 = await fetch(`${baseUrl}/api/payments/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amountInPaise: 20_000,
        provider: "razorpay",
        idempotencyKey: "idem-wh-2",
      }),
    });
    const order2 = (await r2.json()) as PaymentTransaction;

    const payload1 = JSON.stringify({ orderId: order1.id, status: "SUCCESS" });

    // 401 when signature is missing
    const noSigRes = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload1,
    });
    assert.equal(noSigRes.status, 401);

    // 401 when signature is invalid
    const badSigRes = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-signature": "deadbeef",
      },
      body: payload1,
    });
    assert.equal(badSigRes.status, 401);

    // 200 on valid signature -> SUCCESS
    const validSig1 = signWebhookPayload(payload1, TEST_SECRET);
    const okRes1 = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-signature": validSig1,
      },
      body: payload1,
    });
    assert.equal(okRes1.status, 200);
    const updated1 = (await okRes1.json()) as PaymentTransaction;
    assert.equal(updated1.status, "SUCCESS");

    // 409 when trying to overwrite finalized order
    const overwritePayload = JSON.stringify({
      orderId: order1.id,
      status: "FAILED",
    });
    const overwriteSig = signWebhookPayload(overwritePayload, TEST_SECRET);
    const conflictRes = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-signature": overwriteSig,
      },
      body: overwritePayload,
    });
    assert.equal(conflictRes.status, 409);

    // 200 on valid signature -> FAILED for order2
    const payload2 = JSON.stringify({ orderId: order2.id, status: "FAILED" });
    const validSig2 = signWebhookPayload(payload2, TEST_SECRET);
    const okRes2 = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-signature": validSig2,
      },
      body: payload2,
    });
    assert.equal(okRes2.status, 200);
    const updated2 = (await okRes2.json()) as PaymentTransaction;
    assert.equal(updated2.status, "FAILED");
  });

  it("GET /api/payments supports optional ?status= filtering and returns settlement summary", async () => {
    // Filter SUCCESS
    const successRes = await fetch(`${baseUrl}/api/payments?status=SUCCESS`);
    assert.equal(successRes.status, 200);
    const successData = (await successRes.json()) as {
      transactions: PaymentTransaction[];
      summary: SettlementSummary;
    };
    assert.equal(successData.transactions.length, 1);
    assert.equal(successData.summary.totalGrossPaise, 50_000);
    // Stripe fee on 50_000: 2.9% (1450) + 300 = 1750
    assert.equal(successData.summary.totalFeePaise, 1_750);
    assert.equal(successData.summary.netSettlementPaise, 48_250);

    // All transactions
    const allRes = await fetch(`${baseUrl}/api/payments`);
    assert.equal(allRes.status, 200);
    const allData = (await allRes.json()) as {
      transactions: PaymentTransaction[];
      summary: SettlementSummary;
    };
    assert.equal(allData.transactions.length, 3);
    assert.equal(allData.summary.failedTransactionIds.length, 1);

    // 400 on invalid status filter
    const badFilterRes = await fetch(`${baseUrl}/api/payments?status=UNKNOWN`);
    assert.equal(badFilterRes.status, 400);
  });
});
