import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetCurrentUserWithRole = vi.fn();
const mockCreateAdminClient = vi.fn();
const mockCheckRateLimit = vi.fn();
const mockProcessRefund = vi.fn();

vi.mock("@/lib/auth", () => ({
  getCurrentUserWithRole: mockGetCurrentUserWithRole,
}));

vi.mock("@/lib/supabase/server", () => ({
  createAdminClient: mockCreateAdminClient,
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: mockCheckRateLimit,
}));

vi.mock("@/lib/payment-service", () => ({
  processRefund: mockProcessRefund,
}));

describe("Organizer API authorization and check-in", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckRateLimit.mockResolvedValue(true);
  });

  it("rejects unauthenticated and attendee requests to /api/organizer/check-in", async () => {
    const { POST } = await import("../src/app/api/organizer/check-in/route");

    mockGetCurrentUserWithRole.mockResolvedValueOnce(null);
    const unauthRes = await POST(
      new Request("http://localhost/api/organizer/check-in", {
        method: "POST",
        body: JSON.stringify({ token: "abc" }),
      })
    );
    expect(unauthRes.status).toBe(401);

    mockGetCurrentUserWithRole.mockResolvedValueOnce({
      id: "user-1",
      email: "student@college.edu",
      role: "attendee",
    });
    const attendeeRes = await POST(
      new Request("http://localhost/api/organizer/check-in", {
        method: "POST",
        body: JSON.stringify({ token: "abc" }),
      })
    );
    expect(attendeeRes.status).toBe(403);
  });

  it("admits first scan and reports already_used on second scan for organizer", async () => {
    const { POST } = await import("../src/app/api/organizer/check-in/route");

    mockGetCurrentUserWithRole.mockResolvedValue({
      id: "org-1",
      email: "org@college.edu",
      role: "organizer",
    });

    const mockRpc = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          ok: true,
          result: "admitted",
          booking_id: "b-1",
          checked_in_at: "2026-12-26T10:00:00.000Z",
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          ok: true,
          result: "already_used",
          booking_id: "b-1",
          checked_in_at: "2026-12-26T10:00:00.000Z",
        },
        error: null,
      });

    const mockSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: { user_id: "att-1" } })
      .mockResolvedValueOnce({ data: { email: "att@college.edu" } })
      .mockResolvedValueOnce({ data: { user_id: "att-1" } })
      .mockResolvedValueOnce({ data: { email: "att@college.edu" } });

    mockCreateAdminClient.mockReturnValue({
      rpc: mockRpc,
      from: () => ({
        select: () => ({
          eq: () => ({
            single: mockSingle,
          }),
        }),
      }),
    });

    const first = await POST(
      new Request("http://localhost/api/organizer/check-in", {
        method: "POST",
        body: JSON.stringify({ token: "valid-token-64chars" }),
      })
    );
    const firstJson = await first.json();
    expect(first.status).toBe(200);
    expect(firstJson.ok).toBe(true);
    expect(firstJson.data.result).toBe("admitted");
    expect(firstJson.data.attendeeEmail).toBe("att@college.edu");

    const second = await POST(
      new Request("http://localhost/api/organizer/check-in", {
        method: "POST",
        body: JSON.stringify({ token: "valid-token-64chars" }),
      })
    );
    const secondJson = await second.json();
    expect(second.status).toBe(200);
    expect(secondJson.ok).toBe(true);
    expect(secondJson.data.result).toBe("already_used");
    expect(secondJson.data.checkedInAt).toBe("2026-12-26T10:00:00.000Z");
  });

  it("rejects attendee requests to /api/organizer/dashboard and /api/organizer/refunds/retry", async () => {
    const { GET: getDashboard } = await import(
      "../src/app/api/organizer/dashboard/route"
    );
    const { POST: retryRefund } = await import(
      "../src/app/api/organizer/refunds/retry/route"
    );

    mockGetCurrentUserWithRole.mockResolvedValue({
      id: "user-1",
      email: "student@college.edu",
      role: "attendee",
    });

    const dashRes = await getDashboard(
      new Request("http://localhost/api/organizer/dashboard")
    );
    expect(dashRes.status).toBe(403);

    const retryRes = await retryRefund(
      new Request("http://localhost/api/organizer/refunds/retry", {
        method: "POST",
        body: JSON.stringify({ paymentId: "pay_123" }),
      })
    );
    expect(retryRes.status).toBe(403);
  });
});
