/**
 * ChronoMesh Original Media Manifest
 *
 * All custom-generated WebP artwork and fast-start MP4 ambient video loops live
 * inside `apps/web/public/media/`. When `enabled: true`, the WebGL Temporal Rift
 * shader and Blueprint Bento card render these assets natively (with instant
 * WebP poster hydration before video frames stream).
 */

export interface MediaSlotConfig {
  /** Enable once the generated file is placed inside `apps/web/public/media/` */
  enabled: boolean;
  /** Public path to image asset (webp/png/jpg) */
  imageSrc: string;
  /** Optional public path to dark-mode variant image */
  darkImageSrc?: string;
  /** Optional public path to looping muted video asset (mp4/webm) */
  videoSrc?: string;
  /** Aspect ratio hint */
  aspect: string;
  /** Descriptive alt text */
  alt: string;
}

export const CHRONOMESH_MEDIA: Record<
  | "heroSurface"
  | "heroUnderworld"
  | "heroForeground"
  | "architectureEditorial"
  | "bentoShowcaseLoop"
  | "riftBefore"
  | "riftAfter",
  MediaSlotConfig
> = {
  heroSurface: {
    enabled: true,
    imageSrc: "/media/hero-surface-light.webp",
    darkImageSrc: "/media/hero-surface-dark.webp",
    aspect: "16:9",
    alt: "ChronoMesh cobalt halftone armillary sphere temporal blueprint surface",
  },
  heroUnderworld: {
    enabled: true,
    imageSrc: "/media/hero-underworld.webp?v=2",
    videoSrc: "/media/hero-underworld.mp4?v=2",
    aspect: "16:9",
    alt: "Precision titanium and frosted-glass astronomical clockwork rotating around an emerald crystal core",
  },
  heroForeground: {
    enabled: true,
    imageSrc: "/media/hero-foreground.png",
    aspect: "1:1",
    alt: "Sculptural ChronoMesh titanium and emerald crystal armillary ring overlapping the rift",
  },
  architectureEditorial: {
    enabled: true,
    imageSrc: "/media/architecture-editorial.webp?v=2",
    videoSrc: "/media/architecture-editorial.mp4?v=2",
    aspect: "5:4",
    alt: "Royal-cobalt architectural studio with fluted alabaster marble pedestals, brushed titanium gyroscope arcs, and suspended glass prism",
  },
  bentoShowcaseLoop: {
    enabled: false,
    imageSrc: "/media/architecture-editorial.webp",
    videoSrc: "/media/architecture-editorial.mp4",
    aspect: "16:9",
    alt: "Autonomous self-healing guardrail synthesis ambient motion loop",
  },
  riftBefore: {
    enabled: true,
    imageSrc: "/media/rift-before-light.webp",
    darkImageSrc: "/media/rift-before-dark.webp",
    aspect: "16:9",
    alt: "Fractured clockwork multi-agent chaos blueprint before guardrail synthesis",
  },
  riftAfter: {
    enabled: true,
    imageSrc: "/media/rift-after.webp",
    videoSrc: "/media/rift-after.mp4",
    aspect: "16:9",
    alt: "Aligned emerald and white geometric constellation tracks after self-healing",
  },
};
