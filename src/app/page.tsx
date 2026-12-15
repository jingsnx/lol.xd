import { TierList } from "@/components/tier-list";
import { formatPatch, getGameVersion } from "@/lib/ddragon";
import { sampleTierList } from "@/lib/sample-tier-list";

export default async function Home() {
  const version = await getGameVersion();

  return (
    <main className="mx-auto max-w-[1107px] px-4 pb-16 pt-7 text-center">
      <p className="text-lg italic text-ink-muted md:text-[32px] md:leading-[42px]">
        anotha league of legends analytics tool
      </p>
      <h1 className="mb-6 mt-4 text-4xl md:mb-9 md:mt-8 md:text-[64px] md:leading-[72px]">
        Patch{" "}
        <span className="text-brand">{formatPatch(version)}</span> Tier List
      </h1>
      <TierList entries={sampleTierList} version={version} />
    </main>
  );
}
