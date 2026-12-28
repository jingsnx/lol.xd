import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: `Privacy Policy · ${SITE_NAME}` };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p>
        {SITE_NAME} has no accounts, and doesn&apos;t try to identify its visitors. It does count
        visits, as described below.
      </p>

      <section>
        <h2>Visitors</h2>
        <ul>
          <li>The site sets no cookies, and has no ads.</li>
          <li>
            The site uses Vercel Web Analytics to count visits and see which pages are used. For
            each page view, Vercel records the time, the page address, the site that linked to it,
            an approximate location (such as the city), and the browser, operating system and
            device type.
          </li>
          <li>
            To count unique visitors without cookies, Vercel creates an anonymous code from each
            request. Visitor sessions are discarded after 24 hours, and Vercel says the data
            isn&apos;t tied to any individual or IP address. See{" "}
            <a href="https://vercel.com/docs/analytics/privacy-policy">
              Vercel&apos;s Web Analytics privacy page
            </a>
            .
          </li>
          <li>Your browser only loads content from this site, including the champion images.</li>
          <li>
            Like most websites, the company that hosts the site may keep standard request logs,
            such as IP addresses, browser types and the pages requested, to keep it secure and
            running.
          </li>
        </ul>
      </section>

      <section>
        <h2>League of Legends players</h2>
        <p>
          The statistics come from public ranked match data in the Riot Games API. To compute them,{" "}
          {SITE_NAME} stores, for each match: its ID, the patch, the start time, the champions,
          their roles, which team won and the bans. Separately, it keeps a list of the anonymous
          player IDs (PUUIDs) that Riot provides, with each player&apos;s region and rank from the
          public ladder. That list is only used to sample players from every rank, and to avoid
          sampling the same player twice in one day. It isn&apos;t linked to the stored matches.
        </p>
        <p>
          This data stays on the developer&apos;s computer. It does not include summoner names or
          Riot IDs, and the site only shows totals for each champion, never anything about an
          individual player.
        </p>
      </section>

      <section>
        <h2>Changes</h2>
        <p>
          If this policy changes, the date at the top will show when. Riot&apos;s own handling of
          player data is covered by{" "}
          <a href="https://www.riotgames.com/en/privacy-notice">Riot&apos;s Privacy Notice</a>.
        </p>
      </section>
    </LegalPage>
  );
}
