import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from "../src/lib/razorpay";

describe("Razorpay signature verification", () => {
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

  it("accepts a valid webhook HMAC signature on raw body and rejects tampered body", () => {
    const secret = "whsec_test_123";
    const rawBody = JSON.stringify({ event: "payment.captured" });
    const validSig = crypto
      .createHmac("sha256", secret)
      .update(rawBody)
      .digest("hex");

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
});
