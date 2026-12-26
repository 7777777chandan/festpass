import Link from "next/link";
import { getCurrentUserWithRole } from "@/lib/auth";
import { NavbarAuthControls } from "./NavbarAuthControls";

export async function Navbar() {
  const user = await getCurrentUserWithRole();

  return (
    <header className="border-b border-[#17133A]/10 bg-white">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-2">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center gap-2 text-lg font-bold tracking-tight text-[#17133A]"
        >
          <span className="inline-block h-3 w-3 rounded-xs bg-[#FFB000]" />
          FestPass
        </Link>
        <NavbarAuthControls user={user} />
      </div>
    </header>
  );
}
