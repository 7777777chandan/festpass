import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockConfirmAndMaybeRefund = vi.fn();
const webhookStore = new Map<
  string,
  { event_id: string; processed_at: string | null }
>();

vi.mock("@/lib/payment-service", () => ({
  confirmAndMaybeRefund: mockConfirmAndMaybeRefund,
}));

vi.mock("@/lib/supabase/server", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === "webhook_events") {
        return {
          select: () => ({
            eq: (_col: string, val: string) => ({
              maybeSingle: async () => ({
                data: webhookStore.get(val) ?? null,
              }),
            }),
          }),
          upsert: async (row: { event_id: string; processed_at: string | null }) => {
            webhookStore.set(row.event_id, {
              event_id: row.event_id,
              processed_at: row.processed_at,
            });
            return { error: null };
          },
          update: (patch: { processed_at: string | null }) => ({
            eq: async (_col: string, val: string) => {
              const existing = webhookStore.get(val);
              if (existing) {
                webhookStore.set(val, { ...existing, ...patch });
              }
              return { error: null };
            },
          }),
        };
      }
      return {};
    },
  }),
}));

describe("Razorpay webhook deduplication and signature enforcement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    webhookStore.clear();
    process.env.RAZORPAY_WEBHOOK_SECRET = "whsec_test_secret";
  });

  it("rejects invalid webhook signatures with 401", async () => {
    const { POST } = await import("../src/app/api/webhooks/razorpay/route");
    const rawBody = JSON.stringify({ event: "payment.captured" });

    const res = await POST(
      new Request("http://localhost/api/webhooks/razorpay", {
        method: "POST",
        headers: {
          "x-razorpay-signature": "wrong_signature",
          "x-razorpay-event-id": "evt_bad",
        },
        body: rawBody,
      })
    );

    expect(res.status).toBe(401);
    expect(mockConfirmAndMaybeRefund).not.toHaveBeenCalled();
  });

  it("processes the same webhook 5 times with only 1 confirmation result", async () => {
    const { POST } = await import("../src/app/api/webhooks/razorpay/route");
    mockConfirmAndMaybeRefund.mockResolvedValue({
      ok: true,
      action: "confirmed",
    });

    const payload = {
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: "pay_123",
            order_id: "order_123",
            amount: 19900,
            currency: "INR",
            status: "captured",
            notes: { booking_id: "11111111-1111-1111-1111-111111111111" },
          },
        },
      },
    };
    const rawBody = JSON.stringify(payload);
    const sig = crypto
      .createHmac("sha256", "whsec_test_secret")
      .update(rawBody)
      .digest("hex");

    const results = [];
    for (let i = 0; i < 5; i++) {
      const res = await POST(
        new Request("http://localhost/api/webhooks/razorpay", {
          method: "POST",
          headers: {
            "x-razorpay-signature": sig,
            "x-razorpay-event-id": "evt_repeat_5x",
          },
          body: rawBody,
        })
      );
      results.push({ status: res.status, body: await res.json() });
    }

    expect(results.every((r) => r.status === 200 && r.body.ok === true)).toBe(
      true
    );
    expect(Boolean(results[0].body.data.deduplicated)).toBe(false);
    expect(results.slice(1).every((r) => r.body.data.deduplicated === true)).toBe(
      true
    );
    expect(mockConfirmAndMaybeRefund).toHaveBeenCalledTimes(1);
  });
});
