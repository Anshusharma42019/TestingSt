import type { PaymentTransaction } from "../payment";

// Simple in-memory store for orders and a lookup map for idempotency keys
export class PaymentStore {
  private readonly orders = new Map<string, PaymentTransaction>();
  private readonly idempotencyIndex = new Map<string, string>();

  public getById(orderId: string): PaymentTransaction | undefined {
    return this.orders.get(orderId);
  }

  public getByIdempotencyKey(key: string): PaymentTransaction | undefined {
    const orderId = this.idempotencyIndex.get(key);
    if (!orderId) {
      return undefined;
    }
    return this.orders.get(orderId);
  }

  public save(transaction: PaymentTransaction): void {
    this.orders.set(transaction.id, transaction);
    this.idempotencyIndex.set(transaction.idempotencyKey, transaction.id);
  }

  public listAll(): PaymentTransaction[] {
    return Array.from(this.orders.values());
  }
}
