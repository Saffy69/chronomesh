"use client";

import { useCallback, useState } from "react";
import { ControlPlaneShell } from "@/components/ControlPlaneShell";
import { SdkSourceDrawer } from "@/components/SdkSourceDrawer";
import { ArchitectureShowcase } from "@/components/skytear/ArchitectureShowcase";
import { IntroAndStrip } from "@/components/skytear/IntroAndStrip";
import { NightTearBand } from "@/components/skytear/NightTearBand";
import { SkyTearHero } from "@/components/skytear/SkyTearHero";

export function ChronoMeshExperience() {
  const [sdkDrawerOpen, setSdkDrawerOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(true);

  const jumpToControlPlane = useCallback(() => {
    document
      .getElementById("control-plane")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const startJudgeTour = useCallback(() => {
    setTourOpen(true);
    document
      .getElementById("control-plane")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  return (
    <div className="min-h-screen bg-[#bdbdbd]">
      <div className="st-sheet">
        <SkyTearHero
          onOpenSdk={() => setSdkDrawerOpen(true)}
          onJumpToControlPlane={jumpToControlPlane}
          onStartJudgeTour={startJudgeTour}
        />

        <IntroAndStrip />

        <ArchitectureShowcase />

        <ControlPlaneShell
          tourOpen={tourOpen}
          onSetTourOpen={setTourOpen}
          onOpenSdk={() => setSdkDrawerOpen(true)}
        />

        <NightTearBand
          onStartJudgeTour={startJudgeTour}
          onOpenSdk={() => setSdkDrawerOpen(true)}
          onJumpToControlPlane={jumpToControlPlane}
        />
      </div>

      <SdkSourceDrawer
        open={sdkDrawerOpen}
        onClose={() => setSdkDrawerOpen(false)}
      />
    </div>
  );
}
