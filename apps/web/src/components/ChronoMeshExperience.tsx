"use client";

import { useCallback, useState } from "react";
import { ControlPlaneShell } from "@/components/ControlPlaneShell";
import { SdkSourceDrawer } from "@/components/SdkSourceDrawer";
import { BlueprintBento } from "@/components/studio/BlueprintBento";
import { PrimitivesBand } from "@/components/studio/PrimitivesBand";
import { StudioHero } from "@/components/studio/StudioHero";
import { TemporalRiftFooter } from "@/components/studio/TemporalRiftFooter";

export function ChronoMeshExperience() {
  const [sdkDrawerOpen, setSdkDrawerOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const jumpToControlPlane = useCallback(() => {
    document
      .getElementById("control-plane")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const enterFullscreenPlane = useCallback(() => {
    setIsFullscreen(true);
  }, []);

  const startJudgeTour = useCallback(() => {
    setTourOpen(true);
    document
      .getElementById("control-plane")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  return (
    <div
      id="top"
      className="min-h-screen bg-[var(--backdrop)] transition-colors duration-300"
    >
      <div className="cm-sheet">
        <StudioHero
          onOpenSdk={() => setSdkDrawerOpen(true)}
          onJumpToControlPlane={jumpToControlPlane}
          onEnterFullscreenPlane={enterFullscreenPlane}
          onStartJudgeTour={startJudgeTour}
        />

        <PrimitivesBand />

        <BlueprintBento />

        <ControlPlaneShell
          tourOpen={tourOpen}
          onSetTourOpen={setTourOpen}
          onOpenSdk={() => setSdkDrawerOpen(true)}
          isFullscreen={isFullscreen}
          onSetFullscreen={setIsFullscreen}
        />

        <TemporalRiftFooter
          onStartJudgeTour={startJudgeTour}
          onEnterFullscreenPlane={enterFullscreenPlane}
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
