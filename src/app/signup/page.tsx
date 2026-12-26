import { AuthForm } from "@/components/AuthForm";

export default function SignupPage() {
  return (
    <main className="mx-auto w-full max-w-md px-4 py-10">
      <h1 className="text-2xl font-bold tracking-tight text-[#17133A]">
        Create your FestPass account
      </h1>
      <p className="mt-1 text-sm text-[#17133A]/75">
        Sign up as an attendee to reserve your ₹199 fest ticket.
      </p>
      <AuthForm mode="signup" />
    </main>
  );
}
