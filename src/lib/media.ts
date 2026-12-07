/**
 * Site photography in one place.
 * To add a photo: put the file in /public/images (e.g. harriet-portrait.jpg) and set `src: "/images/harriet-portrait.jpg"`.
 * While `src` is empty, a designed brand panel is shown instead, so the layout never looks broken.
 */
export type Media = { src: string; alt: string; label?: string; focus?: string; icon: "nurse" | "study" | "people" | "book" | "globe" | "video" };

// Three professional portraits of Harriet are used across the site:
//   suit (nurse educator, office with globe) · white coat (RN, stethoscope) · navy scrubs (NCLEX books, HGA mug)
const SUIT = "/images/harriet-suit-portrait.webp";
const COAT = "/images/harriet-whitecoat.webp";
const NAVY = "/images/harriet-navy-scrubs.webp";

export const media = {
  heroPortrait: { src: SUIT, focus: "52% 30%", alt: "Harriet K, nurse educator and founder of Hetty Global Academy, seated in a black suit in her office", label: "Nurse Educator", icon: "nurse" },
  heroClass: { src: COAT, focus: "50% 22%", alt: "Harriet K in a white coat with her stethoscope and RN badge", label: "Registered Nurse", icon: "nurse" },
  heroStudy: { src: NAVY, focus: "50% 35%", alt: "Harriet K in navy scrubs with a Hetty Global Academy mug", label: "1:1 coaching", icon: "study" },
  aboutTop: { src: COAT, focus: "50% 25%", alt: "Harriet K, Registered Nurse, in a white coat", icon: "people" },
  aboutBottom: { src: SUIT, focus: "50% 22%", alt: "Harriet K, nurse educator, in her office", icon: "study" },
  videos: { src: SUIT, focus: "50% 20%", alt: "Harriet K, nurse educator", icon: "video" },
  hub: { src: COAT, focus: "50% 30%", alt: "Harriet K in a white coat with her stethoscope", icon: "nurse" },
  mentor: { src: SUIT, focus: "50% 25%", alt: "Portrait of Harriet K, Registered Nurse and nurse educator", label: "Harriet K · RN", icon: "nurse" },
  connect: { src: NAVY, focus: "50% 30%", alt: "Harriet K at her desk with a Hetty Global Academy mug", icon: "video" },
  story: { src: NAVY, focus: "50% 30%", alt: "Harriet K in navy scrubs at her desk", icon: "globe" },
  popup: { src: COAT, focus: "50% 25%", alt: "Harriet K, Registered Nurse", icon: "nurse" },
  program: {
    nursing: { src: NAVY, focus: "50% 30%", alt: "Harriet K in navy scrubs with NCLEX preparation books behind her", icon: "nurse" },
    english: { src: COAT, focus: "50% 25%", alt: "Harriet K, nursing educator, in a white coat", icon: "book" },
    mentorship: { src: SUIT, focus: "55% 25%", alt: "Harriet K in her office beside a globe and global health books", icon: "globe" },
  } as Record<string, Media>,
} satisfies Record<string, Media | Record<string, Media>>;
