import { TierList } from "@/components/tier-list";
import { formatPatch, getGameVersion } from "@/lib/ddragon";
import { sampleTierList } from "@/lib/sample-tier-list";
import { getTierList } from "@/lib/tier-list";
import type { TierListData } from "@/lib/types";

export default async function Home() {
  const version = await getGameVersion();
  const data = getTierList();

  return (
    <main className="mx-auto max-w-[1107px] px-4 pb-16 pt-7 text-center">
      <p className="text-lg italic text-ink-muted md:text-[32px] md:leading-[42px]">
        anotha league of legends analytics tool
      </p>
      <h1 className="mb-6 mt-4 text-4xl md:mb-9 md:mt-8 md:text-[64px] md:leading-[72px]">
        Patch{" "}
        <span className="text-brand">{formatPatch(data?.patch ?? version)}</span>{" "}
        Tier List
      </h1>
      <TierList
        entries={data?.entries ?? sampleTierList}
        version={version}
        note={data ? describe(data) : "Sample data: these stats are placeholders."}
      />
    </main>
  );
}

function describe({ matches, minGames, updatedAt }: TierListData) {
  const date = new Date(updatedAt).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  return `Based on ${matches.toLocaleString("en-US")} matches, updated ${date}. Champions with under ${minGames} games in a role are hidden.`;
}
