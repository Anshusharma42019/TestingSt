export type PaymentProvider = "razorpay" | "stripe";

export type TransactionStatus = "PENDING" | "SUCCESS" | "FAILED";

export interface PaymentTransaction {
  id: string;
  amountInPaise: number;
  feeInPaise: number;
  provider: PaymentProvider;
  status: TransactionStatus;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface SettlementTransactionInput {
  id: string;
  amountInPaise: number;
  feeInPaise: number;
  status: TransactionStatus;
}

export interface SettlementSummary {
  totalGrossPaise: number;
  totalFeePaise: number;
  netSettlementPaise: number;
  failedTransactionIds: string[];
}
