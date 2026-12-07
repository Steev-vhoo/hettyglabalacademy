/**
 * Site photography in one place.
 * To add a photo: put the file in /public/images (e.g. harriet-portrait.jpg) and set `src: "/images/harriet-portrait.jpg"`.
 * While `src` is empty, a designed brand panel is shown instead, so the layout never looks broken.
 */
export type Media = { src: string; alt: string; label?: string; focus?: string; icon: "nurse" | "study" | "people" | "book" | "globe" | "video" };

export const media = {
  heroPortrait: { src: "/images/harriet-suit-portrait.webp", focus: "52% 30%", alt: "Harriet K, nurse educator and founder of Hetty Global Academy, seated in a black suit in her office", label: "Nurse Educator", icon: "nurse" },
  heroClass: { src: "/images/harriet-whitecoat.webp", focus: "50% 22%", alt: "Harriet K in a white coat with her stethoscope and RN badge", label: "Registered Nurse", icon: "nurse" },
  heroStudy: { src: "/images/harriet-navy-scrubs.webp", focus: "50% 35%", alt: "Harriet K in navy scrubs with a Hetty Global Academy mug", label: "1:1 coaching", icon: "study" },
  aboutTop: { src: "/images/harriet-scrubs-landscape.webp", alt: "Harriet K, Registered Nurse, in scrubs", focus: "50% 30%", icon: "people" },
  aboutBottom: { src: "", alt: "A one-to-one coaching session", icon: "study" },
  hub: { src: "/images/harriet-scrubs-portrait.webp", alt: "Harriet K in nursing scrubs", focus: "50% 35%", icon: "nurse" },
  mentor: { src: "/images/harriet-stethoscope-portrait.webp", alt: "Portrait of Harriet K with her stethoscope", focus: "50% 25%", label: "Harriet K · RN", icon: "nurse" },
  connect: { src: "", alt: "A student in a video call with Harriet", icon: "video" },
  story: { src: "/images/harriet-vancouver-portrait.webp", alt: "Harriet K in Vancouver, Canada", focus: "50% 30%", icon: "globe" },
  popup: { src: "/images/harriet-scrubs-portrait.webp", alt: "Harriet K, Registered Nurse", focus: "50% 30%", icon: "nurse" },
  program: {
    nursing: { src: "/images/harriet-stethoscope-wide.webp", alt: "Harriet K, Registered Nurse, with her stethoscope and hospital badge", focus: "50% 30%", icon: "nurse" },
    english: { src: "/images/harriet-scrubs-landscape.webp", alt: "Harriet K, nursing educator", focus: "50% 30%", icon: "book" },
    mentorship: { src: "/images/harriet-vancouver-landscape.webp", alt: "Harriet K at a restaurant overlooking Vancouver harbour at night", focus: "70% 40%", icon: "globe" },
  } as Record<string, Media>,
} satisfies Record<string, Media | Record<string, Media>>;
