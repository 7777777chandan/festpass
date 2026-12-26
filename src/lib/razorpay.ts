import crypto from "node:crypto";

export interface RazorpayOrder {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
  status: string;
}

export interface RazorpayPayment {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
  error_description?: string | null;
}

export interface RazorpayRefund {
  id: string;
  payment_id: string;
  amount: number;
  status: string;
}

export function getRazorpayApiBase(): string {
  const raw =
    process.env.RAZORPAY_API_BASE?.trim() || "https://api.razorpay.com";
  return raw.replace(/\/+$/, "");
}

function getRazorpayAuthHeader(): string {
  const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "rzp_test_mock";
  const keySecret = process.env.RAZORPAY_KEY_SECRET || "mock_key_secret";
  const encoded = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  return `Basic ${encoded}`;
}

async function parseJsonSafe<T>(res: Response): Promise<T | null> {
  const text = await res.text();
  if (!text.trim()) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function formatGatewayError(action: string, status: number, body: string): string {
  if (status === 429) {
    return "Payment mock gateway is temporarily rate-limited. Please wait a few seconds and try again.";
  }
  if (status >= 500) {
    return "Payment mock gateway is currently unavailable. Please try again shortly.";
  }
  return `${action} failed (${status})${body ? `: ${body.slice(0, 120)}` : ""}`;
}

export function verifyCheckoutSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  secret?: string;
}): boolean {
  const secret = params.secret ?? process.env.RAZORPAY_KEY_SECRET;
  if (!secret) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest("hex");

  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(params.signature, "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function signWebhookPayload(rawBody: string, secret?: string): string {
  const key = secret ?? process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!key) {
    throw new Error("RAZORPAY_WEBHOOK_SECRET is not configured.");
  }
  return crypto.createHmac("sha256", key).update(rawBody).digest("hex");
}

export function verifyWebhookSignature(params: {
  rawBody: string;
  signature: string;
  secret?: string;
}): boolean {
  const secret = params.secret ?? process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !params.signature) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(params.rawBody)
    .digest("hex");

  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(params.signature, "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function generateMockId(prefix: "order_mock" | "pay_mock" | "rfnd_mock" | "evt_mock"): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
}

export async function createRazorpayOrder(params: {
  amountPaise: number;
  receipt: string;
  notes: Record<string, string>;
}): Promise<RazorpayOrder> {
  const base = getRazorpayApiBase();
  const res = await fetch(`${base}/v1/orders`, {
    method: "POST",
    headers: {
      Authorization: getRazorpayAuthHeader(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: params.amountPaise,
      currency: "INR",
      receipt: params.receipt,
      payment_capture: 1,
      notes: {
        ...params.notes,
        // Beeceptor's Razorpay OpenAPI mock requires notes_key_1 and notes_key_2
        notes_key_1: params.notes.booking_id ?? params.receipt,
        notes_key_2: params.notes.user_id ?? "festpass",
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(formatGatewayError("Order creation", res.status, errText));
  }

  const data = await parseJsonSafe<Partial<RazorpayOrder>>(res);
  return {
    id: data?.id && data.id.trim() ? data.id : generateMockId("order_mock"),
    amount: data?.amount ?? params.amountPaise,
    currency: data?.currency ?? "INR",
    receipt: data?.receipt ?? params.receipt,
    status: data?.status ?? "created",
  };
}

export async function fetchRazorpayPayment(
  paymentId: string
): Promise<RazorpayPayment> {
  const base = getRazorpayApiBase();
  const res = await fetch(
    `${base}/v1/payments/${encodeURIComponent(paymentId)}`,
    {
      headers: { Authorization: getRazorpayAuthHeader() },
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(formatGatewayError("Fetch payment", res.status, errText));
  }

  const data = await parseJsonSafe<Partial<RazorpayPayment>>(res);
  if (!data?.id) {
    throw new Error("Payment details were empty from gateway.");
  }

  return data as RazorpayPayment;
}

export async function fetchOrderPayments(
  orderId: string
): Promise<RazorpayPayment[]> {
  const base = getRazorpayApiBase();
  const res = await fetch(
    `${base}/v1/orders/${encodeURIComponent(orderId)}/payments`,
    {
      headers: { Authorization: getRazorpayAuthHeader() },
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(
      formatGatewayError("Fetch order payments", res.status, errText)
    );
  }

  const data = await parseJsonSafe<{ items?: RazorpayPayment[] }>(res);
  return data?.items ?? [];
}

export async function fetchPaymentRefunds(
  paymentId: string
): Promise<RazorpayRefund[]> {
  const base = getRazorpayApiBase();
  const res = await fetch(
    `${base}/v1/payments/${encodeURIComponent(paymentId)}/refunds`,
    {
      headers: { Authorization: getRazorpayAuthHeader() },
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(formatGatewayError("Fetch refunds", res.status, errText));
  }

  const data = await parseJsonSafe<{ items?: RazorpayRefund[] }>(res);
  return data?.items ?? [];
}

export async function createRazorpayRefund(
  paymentId: string,
  amountPaise: number
): Promise<RazorpayRefund> {
  const base = getRazorpayApiBase();
  const res = await fetch(
    `${base}/v1/payments/${encodeURIComponent(paymentId)}/refund`,
    {
      method: "POST",
      headers: {
        Authorization: getRazorpayAuthHeader(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ amount: amountPaise }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(formatGatewayError("Refund request", res.status, errText));
  }

  const data = await parseJsonSafe<Partial<RazorpayRefund>>(res);
  return {
    id: data?.id && data.id.trim() ? data.id : generateMockId("rfnd_mock"),
    payment_id: data?.payment_id ?? paymentId,
    amount: data?.amount ?? amountPaise,
    status: data?.status ?? "processed",
  };
}
