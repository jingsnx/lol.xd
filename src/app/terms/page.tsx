import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: `Terms of Service · ${SITE_NAME}` };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service">
      <p>
        {SITE_NAME} is a free, personal project that shows League of Legends champion statistics.
        By using this site, you agree to these terms.
      </p>

      <section>
        <h2>The statistics</h2>
        <p>
          The win, pick and ban rates are estimates from a sample of ranked solo queue matches,
          collected through the Riot Games API. They can be incomplete, out of date or wrong, and
          are for information and entertainment only.
        </p>
      </section>

      <section>
        <h2>Using the site</h2>
        <ul>
          <li>The site is free, and has no accounts, ads or payments.</li>
          <li>
            Don&apos;t try to disrupt it, overload it, or get around any limits on how it is
            accessed.
          </li>
          <li>The site may change, go offline or stop at any time, without notice.</li>
        </ul>
      </section>

      <section>
        <h2>Riot Games</h2>
        <p>
          League of Legends, its champions and their images belong to Riot Games, Inc.{" "}
          {SITE_NAME} isn&apos;t endorsed by Riot Games. Your use of League of Legends itself is
          covered by{" "}
          <a href="https://www.riotgames.com/en/terms-of-service">Riot&apos;s Terms of Service</a>.
        </p>
      </section>

      <section>
        <h2>No warranty</h2>
        <p>
          The site is provided as is, without warranties of any kind. To the extent the law
          allows, {SITE_NAME} isn&apos;t liable for any loss that comes from using it or relying on
          its statistics.
        </p>
      </section>

      <section>
        <h2>Changes</h2>
        <p>
          These terms may change. The date at the top shows when they last did, and using the site
          after a change means you accept the new terms.
        </p>
      </section>
    </LegalPage>
  );
}
