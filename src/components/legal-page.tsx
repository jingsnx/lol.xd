import type { ReactNode } from "react";
import { CONTACT_EMAIL, ISSUES_URL, LEGAL_UPDATED, SHOW_CONTACT } from "@/lib/site";

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto max-w-[760px] px-4 pb-16 pt-10 text-ink-soft md:pt-14">
      <h1 className="text-4xl text-ink md:text-5xl">{title}</h1>
      <p className="mt-3 text-sm text-ink-muted">Last updated {LEGAL_UPDATED}</p>
      <div className="mt-8 space-y-6 leading-relaxed [&_a]:text-accent [&_a]:underline [&_a]:underline-offset-4 [&_h2]:mb-2 [&_h2]:text-2xl [&_h2]:text-ink [&_li]:ml-5 [&_p+p]:mt-3 [&_li]:list-disc [&_ul]:space-y-1">
        {children}
        {SHOW_CONTACT && (
          <section>
            <h2>Contact</h2>
            <p>
              Found a bug or have a suggestion? <a href={ISSUES_URL}>Open an issue on GitHub</a>.
              Issues are public.
            </p>
            {CONTACT_EMAIL && (
              <p>
                For anything private, <a href={`mailto:${CONTACT_EMAIL}`}>send an email</a>.
              </p>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
