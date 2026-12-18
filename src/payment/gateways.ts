import type { PaymentProvider } from "./types";

// Base blueprint that every payment gateway (Razorpay, Stripe, etc.) extends
export abstract class BasePaymentGateway {
  public abstract readonly provider: PaymentProvider;

  // Make sure we only ever work with whole paise amounts above zero
  protected assertValidAmount(amountInPaise: number): void {
    if (!Number.isInteger(amountInPaise) || amountInPaise <= 0) {
      throw new Error(
        `amountInPaise must be a positive integer, received: ${amountInPaise}`
      );
    }
  }

  // Each gateway implements its own fee formula here
  public abstract calculateFee(amountInPaise: number): number;
}

// Razorpay charges a flat 2% fee
export class RazorpayGateway extends BasePaymentGateway {
  public readonly provider: PaymentProvider = "razorpay";

  public calculateFee(amountInPaise: number): number {
    this.assertValidAmount(amountInPaise);
    return Math.round((amountInPaise * 2) / 100);
  }
}

// Stripe charges 2.9% plus ₹3 (300 paise) per transaction
export class StripeGateway extends BasePaymentGateway {
  public readonly provider: PaymentProvider = "stripe";

  public calculateFee(amountInPaise: number): number {
    this.assertValidAmount(amountInPaise);
    return Math.round((amountInPaise * 29) / 1000) + 300;
  }
}

// Picks and returns the right gateway class for a given provider name
export class PaymentFactory {
  public static getGateway(provider: PaymentProvider): BasePaymentGateway {
    switch (provider) {
      case "razorpay":
        return new RazorpayGateway();
      case "stripe":
        return new StripeGateway();
      default: {
        const exhaustiveCheck: never = provider;
        throw new Error(`Unsupported payment provider: ${String(exhaustiveCheck)}`);
      }
    }
  }
}
