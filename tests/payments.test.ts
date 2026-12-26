import crypto from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createRazorpayOrder,
  signWebhookPayload,
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from "../src/lib/razorpay";

describe("Razorpay & Beeceptor mock payment helpers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("accepts a valid checkout HMAC signature and rejects tampered ones", () => {
    const secret = "test_secret_123";
    const orderId = "order_ABC";
    const paymentId = "pay_XYZ";
    const validSig = crypto
      .createHmac("sha256", secret)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    expect(
      verifyCheckoutSignature({
        orderId,
        paymentId,
        signature: validSig,
        secret,
      })
    ).toBe(true);

    expect(
      verifyCheckoutSignature({
        orderId,
        paymentId,
        signature: "tampered_signature",
        secret,
      })
    ).toBe(false);
  });

  it("signs and verifies webhook HMAC-SHA256 payloads", () => {
    const secret = "whsec_test_123";
    const rawBody = JSON.stringify({ event: "payment.captured" });
    const validSig = signWebhookPayload(rawBody, secret);

    expect(
      verifyWebhookSignature({
        rawBody,
        signature: validSig,
        secret,
      })
    ).toBe(true);

    expect(
      verifyWebhookSignature({
        rawBody: rawBody + " ",
        signature: validSig,
        secret,
      })
    ).toBe(false);
  });

  it("generates unique fallback order IDs when Beeceptor returns empty or fixed responses", async () => {
    process.env.RAZORPAY_API_BASE = "https://razorpay-mock-api.proxy.beeceptor.com";
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response("", { status: 200 })
    );

    const o1 = await createRazorpayOrder({
      amountPaise: 19900,
      receipt: "rcpt_1",
      notes: { booking_id: "b1", user_id: "u1" },
    });
    const o2 = await createRazorpayOrder({
      amountPaise: 19900,
      receipt: "rcpt_2",
      notes: { booking_id: "b2", user_id: "u2" },
    });

    expect(o1.id).toMatch(/^order_mock_/);
    expect(o2.id).toMatch(/^order_mock_/);
    expect(o1.id).not.toBe(o2.id);
  });

  it("shows clear errors when Beeceptor is rate-limited (429) or down (503)", async () => {
    process.env.RAZORPAY_API_BASE = "https://razorpay-mock-api.proxy.beeceptor.com";

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Too Many Requests", { status: 429 })
    );
    await expect(
      createRazorpayOrder({
        amountPaise: 19900,
        receipt: "rcpt_rate",
        notes: { booking_id: "b1", user_id: "u1" },
      })
    ).rejects.toThrow(/rate-limited/i);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Service Unavailable", { status: 503 })
    );
    await expect(
      createRazorpayOrder({
        amountPaise: 19900,
        receipt: "rcpt_down",
        notes: { booking_id: "b1", user_id: "u1" },
      })
    ).rejects.toThrow(/unavailable/i);
  });
});
