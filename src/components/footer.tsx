import Link from "next/link";
import { SITE_NAME } from "@/lib/site";

const linkClass = "underline-offset-4 transition-colors hover:text-ink hover:underline";

export function Footer() {
  return (
    <footer className="bg-panel">
      <div className="mx-auto flex max-w-[1304px] flex-col gap-3 px-4 py-6 text-sm text-ink-muted md:flex-row md:items-start md:justify-between md:gap-12 xl:px-6">
        {/* Riot requires this to be readily visible, so it is not fine print. */}
        <p className="max-w-[760px] leading-relaxed">
          {SITE_NAME} isn&apos;t endorsed by Riot Games and doesn&apos;t reflect the views or
          opinions of Riot Games or anyone officially involved in producing or managing Riot
          Games properties. Riot Games, and all associated properties are trademarks or
          registered trademarks of Riot Games, Inc.
        </p>
        <nav aria-label="Legal" className="flex shrink-0 gap-6 text-ink-soft">
          <Link href="/terms" className={linkClass}>
            Terms of Service
          </Link>
          <Link href="/privacy" className={linkClass}>
            Privacy Policy
          </Link>
        </nav>
      </div>
    </footer>
  );
}
