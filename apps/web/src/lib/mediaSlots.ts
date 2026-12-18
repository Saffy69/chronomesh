/**
 * ChronoMesh Original Media Manifest
 *
 * Drop your custom-generated images or looping MP4/WebM videos into
 * `apps/web/public/media/` matching the filenames below, then flip `enabled: true`
 * for any slot you want to activate.
 *
 * When `enabled: false`, every slot renders bespoke real-time procedural
 * WebGL / Canvas / Halftone artwork tailored to both Light and Dark modes
 * with zero external stock references and zero 404 network errors.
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
    enabled: false,
    imageSrc: "/media/hero-surface-light.webp",
    darkImageSrc: "/media/hero-surface-dark.webp",
    aspect: "16:9",
    alt: "ChronoMesh cobalt halftone temporal blueprint surface",
  },
  heroUnderworld: {
    enabled: false,
    imageSrc: "/media/hero-underworld.webp",
    videoSrc: "/media/hero-underworld.mp4",
    aspect: "16:9",
    alt: "Counterfactual multi-agent parallel timeline compute lattice",
  },
  heroForeground: {
    enabled: false,
    imageSrc: "/media/hero-foreground.png",
    aspect: "1:1",
    alt: "Sculptural ChronoMesh temporal compass artifact overlapping the rift",
  },
  architectureEditorial: {
    enabled: false,
    imageSrc: "/media/architecture-editorial.webp",
    videoSrc: "/media/architecture-editorial.mp4",
    aspect: "5:4",
    alt: "Editorial architectural visual of ChronoMesh time-travel branching",
  },
  bentoShowcaseLoop: {
    enabled: false,
    imageSrc: "/media/bento-healing-poster.webp",
    videoSrc: "/media/bento-healing-loop.mp4",
    aspect: "16:9",
    alt: "Autonomous self-healing guardrail synthesis ambient motion loop",
  },
  riftBefore: {
    enabled: false,
    imageSrc: "/media/rift-before-light.webp",
    darkImageSrc: "/media/rift-before-dark.webp",
    aspect: "16:9",
    alt: "Unpatched multi-agent workflow chaos surface",
  },
  riftAfter: {
    enabled: false,
    imageSrc: "/media/rift-after.webp",
    videoSrc: "/media/rift-after.mp4",
    aspect: "16:9",
    alt: "Deterministic self-healed multi-agent constellation",
  },
};
