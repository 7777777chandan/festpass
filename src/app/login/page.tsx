import { Suspense } from "react";
import { AuthForm } from "@/components/AuthForm";

async function LoginContent({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const nextPath =
    params.next && params.next.startsWith("/") ? params.next : "/";
  return <AuthForm mode="login" nextPath={nextPath} />;
}

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  return (
    <main className="mx-auto w-full max-w-md px-4 py-10">
      <h1 className="text-2xl font-bold tracking-tight text-[#17133A]">
        Log in to FestPass
      </h1>
      <p className="mt-1 text-sm text-[#17133A]/75">
        Book your pass or view your QR ticket.
      </p>
      <Suspense
        fallback={
          <div className="mt-6 rounded-lg border border-[#17133A]/15 bg-white p-5 text-sm font-medium text-[#17133A]/70">
            Loading login form...
          </div>
        }
      >
        <LoginContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
