import crypto from "node:crypto";
import express, { type Express, type Request, type Response } from "express";
import cors from "cors";
import {
  PaymentFactory,
  summarizeSettlement,
  type PaymentProvider,
  type PaymentTransaction,
  type TransactionStatus,
} from "../payment";
import { PaymentStore } from "./store";
import { verifyWebhookSignature } from "./webhook";

export interface AppOptions {
  store?: PaymentStore;
  webhookSecret?: string;
}

interface RequestWithRawBody extends Request {
  rawBody?: Buffer;
}

const VALID_PROVIDERS: ReadonlySet<string> = new Set<PaymentProvider>([
  "razorpay",
  "stripe",
]);

const VALID_STATUSES: ReadonlySet<string> = new Set<TransactionStatus>([
  "PENDING",
  "SUCCESS",
  "FAILED",
]);

function isPaymentProvider(value: unknown): value is PaymentProvider {
  return typeof value === "string" && VALID_PROVIDERS.has(value);
}

function isTransactionStatus(value: unknown): value is TransactionStatus {
  return typeof value === "string" && VALID_STATUSES.has(value);
}

export function createApp(options: AppOptions = {}): Express {
  const app = express();
  const store = options.store ?? new PaymentStore();
  const webhookSecret =
    options.webhookSecret ?? process.env.WEBHOOK_SECRET ?? "dev-webhook-secret";

  app.use(cors());
  // Keep the raw request bytes so we can verify the webhook signature accurately
  app.use(
    express.json({
      verify: (req, _res, buf) => {
        (req as RequestWithRawBody).rawBody = buf;
      },
    })
  );

  app.get("/", (_req: Request, res: Response) => {
    res.status(200).json({
      ok: true,
      service: "Fintech Payment Gateway API",
      endpoints: [
        "GET /health",
        "GET /api/payments",
        "POST /api/payments/create",
        "POST /api/payments/webhook",
      ],
    });
  });

  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({ ok: true });
  });

  // Create a new PENDING order, or hand back the existing one if the idempotencyKey was already used
  app.post("/api/payments/create", (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== "object") {
      res.status(400).json({ error: "Request body must be a JSON object" });
      return;
    }

    const { amountInPaise, provider, idempotencyKey } = body;

    if (
      typeof amountInPaise !== "number" ||
      !Number.isInteger(amountInPaise) ||
      amountInPaise <= 0
    ) {
      res.status(400).json({
        error: "amountInPaise must be a positive integer",
      });
      return;
    }

    if (!isPaymentProvider(provider)) {
      res.status(400).json({
        error: "provider must be either 'razorpay' or 'stripe'",
      });
      return;
    }

    if (
      typeof idempotencyKey !== "string" ||
      idempotencyKey.trim().length === 0
    ) {
      res.status(400).json({
        error: "idempotencyKey must be a non-empty string",
      });
      return;
    }

    const trimmedKey = idempotencyKey.trim();
    const existingOrder = store.getByIdempotencyKey(trimmedKey);
    if (existingOrder) {
      res.status(200).json(existingOrder);
      return;
    }

    const gateway = PaymentFactory.getGateway(provider);
    const feeInPaise = gateway.calculateFee(amountInPaise);
    const now = new Date().toISOString();

    const newOrder: PaymentTransaction = {
      id: `ord_${crypto.randomUUID()}`,
      amountInPaise,
      feeInPaise,
      provider,
      status: "PENDING",
      idempotencyKey: trimmedKey,
      createdAt: now,
      updatedAt: now,
    };

    store.save(newOrder);
    res.status(201).json(newOrder);
  });

  // Handle gateway webhook callbacks: verify signature first, then move PENDING -> SUCCESS or FAILED
  app.post("/api/payments/webhook", (req: Request, res: Response) => {
    const reqWithRaw = req as RequestWithRawBody;
    const rawPayload = reqWithRaw.rawBody ?? JSON.stringify(req.body ?? {});
    const signatureHeader = req.header("x-webhook-signature");

    if (!verifyWebhookSignature(rawPayload, signatureHeader, webhookSecret)) {
      res.status(401).json({ error: "Invalid or missing webhook signature" });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== "object") {
      res.status(400).json({ error: "Request body must be a JSON object" });
      return;
    }

    const { orderId, status } = body;

    if (typeof orderId !== "string" || orderId.trim().length === 0) {
      res.status(400).json({ error: "orderId must be a non-empty string" });
      return;
    }

    if (status !== "SUCCESS" && status !== "FAILED") {
      res.status(400).json({
        error: "status must be 'SUCCESS' or 'FAILED'",
      });
      return;
    }

    const existingOrder = store.getById(orderId.trim());
    if (!existingOrder) {
      res.status(404).json({ error: `Order not found: ${orderId}` });
      return;
    }

    // State guard: once an order is SUCCESS or FAILED, never let another webhook overwrite it
    if (existingOrder.status !== "PENDING") {
      res.status(409).json({
        error: `Order ${existingOrder.id} is already finalized with status ${existingOrder.status}`,
      });
      return;
    }

    const updatedOrder: PaymentTransaction = {
      ...existingOrder,
      status,
      updatedAt: new Date().toISOString(),
    };

    store.save(updatedOrder);
    res.status(200).json(updatedOrder);
  });

  // Return all orders (or filter by ?status=) along with the settlement summary
  app.get("/api/payments", (req: Request, res: Response) => {
    const statusParam = req.query.status;

    if (statusParam !== undefined) {
      if (!isTransactionStatus(statusParam)) {
        res.status(400).json({
          error: "status filter must be one of PENDING, SUCCESS, FAILED",
        });
        return;
      }
    }

    const allTransactions = store.listAll();
    const transactions = statusParam
      ? allTransactions.filter((tx) => tx.status === statusParam)
      : allTransactions;

    const summary = summarizeSettlement(transactions);

    res.status(200).json({
      transactions,
      summary,
    });
  });

  return app;
}
